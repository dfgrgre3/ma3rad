import { assertRowVersion } from '../../../shared/optimisticLock';
import { v4 as uuidv4 } from 'uuid';
import { localDateString } from '../../../../utils/shared/date';
import { postLedgerEntry } from '../../../../database/repositories/ledger';
import { InventoryLocationStockService } from '../../inventory/InventoryLocationStockService';
import { InventoryCostingService } from '../../inventory/InventoryCostingService';
import { SiteService } from '../../organization/SiteService';
import { PermissionService } from '../../auth/PermissionService';
import { BusinessRecordSyncService } from '../../../../sync/BusinessRecordSyncService';
import { UnitConsistencyService } from '../../products/UnitConsistencyService';
import type { ManufacturingContext } from './context';
import { assertWorkCenterEligible } from './workCenters';
import { assertHseWorkAuthorization } from './hse';
import type { BomsModule } from './boms';
import { ManufacturingRoutesModule } from './routes';
import { assertDate, PRIORITIES } from './shared';
import { MANUFACTURING_ACTION_PERMISSIONS as MFG_PERM, MANUFACTURING_SOD as MFG_SOD } from './manufacturingPermissions';
import type {
  CreateProductionOrderDTO,
  CreateProductionOrderFromSalesItemDTO,
  DailyProductionSnapshot,
  ProductionMaterialStatus,
  ProductionFloorRow,
  ProductionOrder,
  ProductionOrderMaterial,
  ProductionOrderOperation,
  ProductionReceiptDetails,
  ProductionReceiptRow,
  ProductionOrderRelatedDocument,
  SalesOrderProductionCandidate,
  SalesOrderProductionOverviewRow,
  UpdateProductionOrderDTO,
  WipOrder,
} from './types';

/** خيارات صرف الخامة: المستند الكامل (عملية، مخزن، موقع، لوط، باركود…). */
export interface ConsumeMaterialOptions {
  operationId?: string;
  workCenterId?: string;
  warehouseId?: string;
  locationId?: string;
  lotRef?: string;
  serialRef?: string;
  barcode?: string;
  expiryDate?: string;
  idempotencyKey?: string;
  overrideReason?: string;
  notes?: string;
  /** صرف تلقائي مدفوع بالعمليات (Backflush) — يُوثّق كنوع حركة مختلف. */
  backflush?: boolean;
}

export interface ReturnMaterialOptions {
  warehouseId?: string;
  locationId?: string;
  lotRef?: string;
  idempotencyKey?: string;
}

/** Production-order lifecycle queries. Extracted verbatim from ManufacturingService. */
export class ProductionOrdersModule {
  private readonly ctx: ManufacturingContext;
  private readonly boms: BomsModule;
  private readonly routes: ManufacturingRoutesModule;
  constructor(ctx: ManufacturingContext, boms: BomsModule, routes?: ManufacturingRoutesModule) {
    this.ctx = ctx;
    this.boms = boms;
    this.routes = routes || new ManufacturingRoutesModule(ctx);
  }

  private getAccountMappingScope(orderId: string, productId: string) {
    const row = this.ctx.db.query<{ siteId: string | null; productCategoryId: string | null }>(
      `SELECT o.site_id AS siteId, p.category_id AS productCategoryId
       FROM production_orders o JOIN products p ON p.id = ?
       WHERE o.id = ?`,
      [productId, orderId]
    )[0];
    return { siteId: row?.siteId, productCategoryId: row?.productCategoryId };
  }

  private decorateOrder(order: ProductionOrder): ProductionOrder {
    return order;
  }

  public loadOrderMaterials(orderId: string): ProductionOrderMaterial[] {
    return this.ctx.db.query<ProductionOrderMaterial>(
      `SELECT m.*, p.name AS product_name
       FROM production_order_materials m
       LEFT JOIN products p ON p.id = m.product_id
       WHERE m.order_id = ?
       ORDER BY m.created_at`,
      [orderId]
    );
  }

  public loadOrderOperations(orderId: string): ProductionOrderOperation[] {
    return this.ctx.db.query<ProductionOrderOperation>(
      `SELECT o.*, o.manufacturing_route_operation_id AS manufacturingRouteOperationId,
              w.name AS work_center_name, emp.full_name AS operator_name
       FROM production_order_operations o
       LEFT JOIN work_centers w ON w.id = o.work_center_id
       LEFT JOIN employees emp ON emp.id = o.operator_id
       WHERE o.order_id = ?
       ORDER BY o.sequence, o.created_at`,
      [orderId]
    );
  }

  public getOrderInternal(id: string): ProductionOrder | null {
    const rows = this.ctx.db.query<ProductionOrder>(
      `SELECT o.*, p.name AS product_name, b.name AS bom_name, br.name AS branch_name, w.name AS warehouseName, o.warehouse_id AS warehouseId,
              so.order_number AS salesOrderNumber, c.name AS customerName
       FROM production_orders o
       JOIN products p ON p.id = o.product_id
       JOIN bills_of_materials b ON b.id = o.bom_id
       LEFT JOIN branches br ON br.id = o.branch_id
       LEFT JOIN warehouses w ON w.id = o.warehouse_id
       LEFT JOIN orders so ON so.id = o.sales_order_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.id = ?`,
      [id]
    );
    const order = (rows as unknown as ProductionOrder[])[0];
    if (!order) return null;
    order.materials = this.loadOrderMaterials(id);
    order.operations = this.loadOrderOperations(id);
    return order;
  }

  public getProductionOrders(branchId?: string, siteId?: string): ProductionOrder[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view']);
    if (branchId) this.ctx.branchAccess.requireBranchAccess(branchId, actor);
    const scope = this.ctx.branchAccess.sqlScope('po.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: Array<string> = [...scope.params];
    if (branchId) {
      conditions.push('po.branch_id = ?');
      params.push(branchId);
    }
    const site = this.ctx.siteScope(siteId, 'po');
    if (site) {
      conditions.push(site.clause);
      params.push(...site.params);
    }
    const orders = this.ctx.db.query<ProductionOrder>(
      `SELECT po.*, p.name AS product_name, b.name AS bom_name, br.name AS branch_name, w.name AS warehouseName, po.warehouse_id AS warehouseId,
              so.order_number AS salesOrderNumber, c.name AS customerName
       FROM production_orders po
       JOIN products p ON p.id = po.product_id
       JOIN bills_of_materials b ON b.id = po.bom_id
       LEFT JOIN branches br ON br.id = po.branch_id
       LEFT JOIN warehouses w ON w.id = po.warehouse_id
       LEFT JOIN orders so ON so.id = po.sales_order_id
       LEFT JOIN customers c ON c.id = po.customer_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY po.created_at DESC`,
      params
    );
    return orders.map((order) => {
      order.materials = this.loadOrderMaterials(order.id);
      order.operations = this.loadOrderOperations(order.id);
      return order;
    });
  }

  /** Live production-floor snapshot for released/in-progress orders. */
  public getProductionFloor(siteId?: string): ProductionFloorRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.orders.execute']);
    const scope = this.ctx.branchAccess.sqlScope('po.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'po');
    const conditions = [`po.status IN ('RELEASED', 'IN_PROGRESS')`, scope.clause];
    const params: string[] = [...scope.params];
    if (site) {
      conditions.push(site.clause);
      params.push(...site.params);
    }
    const orders = this.ctx.db.query<ProductionOrder>(
      `SELECT po.*, po.operation_shift_id AS operationShiftId, p.name AS product_name, b.name AS bom_name,
              br.name AS branch_name, w.name AS warehouseName, po.warehouse_id AS warehouseId,
              so.order_number AS salesOrderNumber, c.name AS customerName
       FROM production_orders po
       JOIN products p ON p.id = po.product_id
       JOIN bills_of_materials b ON b.id = po.bom_id
       LEFT JOIN branches br ON br.id = po.branch_id
       LEFT JOIN warehouses w ON w.id = po.warehouse_id
       LEFT JOIN orders so ON so.id = po.sales_order_id
       LEFT JOIN customers c ON c.id = po.customer_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY CASE po.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
                po.due_date IS NULL, po.due_date, po.created_at`,
      params
    );
    const heldByOrder = new Map<string, number>();
    for (const row of this.ctx.db.query<{ orderId: string; qty: number }>(
      `SELECT production_order_id AS orderId, COALESCE(SUM(quantity_m2), 0) AS qty
       FROM production_qc_holds WHERE status = 'HELD' GROUP BY production_order_id`
    )) {
      heldByOrder.set(row.orderId, Number(row.qty || 0));
    }
    return orders.map((order) => {
      const operations = this.loadOrderOperations(order.id);
      const materials = this.loadOrderMaterials(order.id);
      const opsCompleted = operations.filter((op) => op.status === 'COMPLETED').length;
      const opsInProgress = operations.filter((op) => op.status === 'IN_PROGRESS').length;
      const currentOp = operations.find((op) => op.status === 'IN_PROGRESS')
        || operations.find((op) => op.status === 'PENDING')
        || null;
      const materialsPlannedQty = materials.reduce((sum, row) => sum + Number(row.plannedQty || 0), 0);
      const materialsConsumedQty = materials.reduce((sum, row) => sum + Number(row.consumedQty || 0), 0);
      const progressPercent = operations.length > 0
        ? Math.round((opsCompleted / operations.length) * 100)
        : materialsPlannedQty > 0
          ? Math.round(Math.min(1, materialsConsumedQty / materialsPlannedQty) * 100)
          : 0;
      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        productName: order.productName,
        quantity: order.quantity,
        producedQty: Number((order as any).producedQty || 0),
        status: order.status,
        priority: order.priority,
        dueDate: order.dueDate,
        branchName: order.branchName,
        warehouseName: order.warehouseName,
        salesOrderNumber: order.salesOrderNumber,
        customerName: order.customerName,
        operationShiftId: order.operationShiftId || null,
        opsTotal: operations.length,
        opsCompleted,
        opsInProgress,
        currentOperation: currentOp
          ? {
              workCenterName: currentOp.workCenterName,
              sequence: currentOp.sequence,
              plannedMinutes: currentOp.plannedMinutes,
              status: currentOp.status,
            }
          : null,
        materialsTotal: materials.length,
        materialsPlannedQty,
        materialsConsumedQty,
        materialsShort: materials.filter((row) => row.status === 'SHORTAGE').length,
        progressPercent,
        qcHeldQty: heldByOrder.get(order.id) || 0,
      };
    });
  }

  /**
   * Daily production snapshot for the overview dashboard: planned vs actual
   * output for a given date, running orders, downtime and scrap totals,
   * plus per-product and per-shift breakdowns.
   */
  public getDailyProductionSnapshot(date?: string, siteId?: string): DailyProductionSnapshot {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view']);
    const day = date || localDateString();
    const nextDay = (() => {
      const d = new Date(`${day}T00:00:00`);
      d.setDate(d.getDate() + 1);
      return d.toISOString().slice(0, 10);
    })();
    const scope = this.ctx.branchAccess.sqlScope('po.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'po');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const siteParams = site?.params ?? [];

    // Planned target: remaining quantity of orders due today that are not
    // finished or cancelled.
    const targetRow = this.ctx.db.query<{ cnt: number; qty: number }>(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(po.quantity - COALESCE(po.produced_qty, 0)), 0) AS qty
       FROM production_orders po
       WHERE po.due_date = ? AND po.status NOT IN ('COMPLETED', 'CANCELLED') AND ${scope.clause}${siteClause}`,
      [day, ...scope.params, ...siteParams]
    )[0];

    // Actual output: finished-goods batches received today, grouped by product.
    const byProductRows = this.ctx.db.query<{ productName: string; qty: number }>(
      `SELECT p.name AS productName, COALESCE(SUM(pb.quantity_m2), 0) AS qty
       FROM product_batches pb
       JOIN products p ON p.id = pb.product_id
       JOIN production_orders po ON po.id = pb.production_order_id
       WHERE pb.production_date = ? AND ${scope.clause}${siteClause}
       GROUP BY pb.product_id ORDER BY qty DESC`,
      [day, ...scope.params, ...siteParams]
    );
    const producedQty = byProductRows.reduce((sum, row) => sum + (Number(row.qty) || 0), 0);

    const running = this.ctx.db.query<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM production_orders po
       WHERE po.status = 'IN_PROGRESS' AND ${scope.clause}${siteClause}`,
      [...scope.params, ...siteParams]
    )[0];

    // Downtime recorded today (created_at is an ISO timestamp).
    const dtScope = this.ctx.branchAccess.sqlScope('d.branch_id', undefined, actor);
    const dtSite = this.ctx.siteScope(siteId, 'd');
    const dtSiteClause = dtSite ? ` AND ${dtSite.clause}` : '';
    const downtime = this.ctx.db.query<{ events: number; minutes: number }>(
      `SELECT COUNT(*) AS events, COALESCE(SUM(d.minutes), 0) AS minutes
       FROM manufacturing_downtime d
       WHERE d.created_at >= ? AND d.created_at < ? AND ${dtScope.clause}${dtSiteClause}`,
      [`${day}T00:00:00`, `${nextDay}T00:00:00`, ...dtScope.params, ...(dtSite?.params ?? [])]
    )[0];

    // Scrap disposed today.
    const scrapScope = this.ctx.branchAccess.sqlScope('q.branch_id', 'po.branch_id', actor);
    const scrapSite = this.ctx.siteScope(siteId, 'q');
    const scrapSiteClause = scrapSite ? ` AND ${scrapSite.clause}` : '';
    const scrap = this.ctx.db.query<{ qty: number }>(
      `SELECT COALESCE(SUM(q.disposition_qty), 0) AS qty
       FROM manufacturing_quality_checks q
       JOIN production_orders po ON po.id = q.production_order_id
       WHERE q.disposition = 'SCRAP' AND q.disposition_at >= ? AND q.disposition_at < ? AND ${scrapScope.clause}${scrapSiteClause}`,
      [`${day}T00:00:00`, `${nextDay}T00:00:00`, ...scrapScope.params, ...(scrapSite?.params ?? [])]
    )[0];

    // Per-shift production recorded for shifts whose business date is today.
    const shiftScope = this.ctx.branchAccess.sqlScope('os.branch_id', undefined, actor);
    const shiftSite = this.ctx.siteScope(siteId, 'os', false);
    const shiftSiteClause = shiftSite ? ` AND ${shiftSite.clause}` : '';
    const byShift = this.ctx.db.query<{
      shiftName: string; producedQty: number; goodQty: number; scrapQty: number; downtimeMinutes: number;
    }>(
      `SELECT d.name AS shiftName,
              COALESCE(SUM(p.produced_qty), 0) AS producedQty,
              COALESCE(SUM(p.good_qty), 0) AS goodQty,
              COALESCE(SUM(p.scrap_qty), 0) AS scrapQty,
              COALESCE(SUM(p.downtime_minutes), 0) AS downtimeMinutes
       FROM operation_shift_production p
       JOIN operation_shifts os ON os.id = p.operation_shift_id
       JOIN attendance_shifts d ON d.id = os.definition_id
       WHERE os.business_date = ? AND ${shiftScope.clause}${shiftSiteClause}
       GROUP BY os.id ORDER BY d.name`,
      [day, ...shiftScope.params, ...(shiftSite?.params ?? [])]
    ).map((row) => ({
      shiftName: row.shiftName,
      producedQty: Number(row.producedQty) || 0,
      goodQty: Number(row.goodQty) || 0,
      scrapQty: Number(row.scrapQty) || 0,
      downtimeMinutes: Number(row.downtimeMinutes) || 0,
    }));

    const targetQty = Number(targetRow?.qty || 0);
    return {
      date: day,
      targetQty,
      ordersDueToday: Number(targetRow?.cnt || 0),
      producedQty,
      ordersRunning: Number(running?.cnt || 0),
      downtimeEvents: Number(downtime?.events || 0),
      downtimeMinutes: Number(downtime?.minutes || 0),
      scrapQtyToday: Number(scrap?.qty || 0),
      progressPercent: targetQty > 0 ? Math.round((producedQty / targetQty) * 100) : null,
      byProduct: byProductRows.map((row) => ({ productName: row.productName, qty: Number(row.qty) || 0 })),
      byShift,
    };
  }

  /** Finished-goods receipt registry: every production batch with its QC status. */
  public getProductionReceipts(limit = 200, siteId?: string): ProductionReceiptRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view']);
    const scope = this.ctx.branchAccess.sqlScope('po.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'po');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit) || 200));
    const rows = this.ctx.db.query<any>(
      `SELECT pb.id AS batchId, pb.batch_number AS batchNumber,
              pb.product_id AS productId, p.name AS productName,
              po.id AS orderId, po.order_number AS orderNumber, po.status AS orderStatus,
              pb.quantity_m2 AS quantity, pb.quantity_remaining_m2 AS quantityRemaining,
              pb.warehouse_id AS warehouseId, w.name AS warehouseName,
              pb.production_date AS productionDate, pb.received_date AS receivedDate,
              pb.quality_certificate_ref AS qualityCertificateRef,
              pb.created_at AS createdAt,
              (SELECT COALESCE(SUM(h.quantity_m2), 0) FROM production_qc_holds h
               WHERE h.product_batch_id = pb.id AND h.status = 'HELD') AS qcHeldQty
       FROM product_batches pb
       JOIN production_orders po ON po.id = pb.production_order_id
       JOIN products p ON p.id = pb.product_id
       LEFT JOIN warehouses w ON w.id = pb.warehouse_id
       WHERE ${scope.clause}${siteClause}
       ORDER BY pb.created_at DESC
       LIMIT ?`,
      [...scope.params, ...(site?.params ?? []), safeLimit]
    );
    return rows.map((row) => ({
      batchId: row.batchId,
      batchNumber: row.batchNumber,
      productId: row.productId,
      productName: row.productName,
      orderId: row.orderId,
      orderNumber: row.orderNumber,
      orderStatus: row.orderStatus,
      quantity: Number(row.quantity) || 0,
      quantityRemaining: Number(row.quantityRemaining) || 0,
      warehouseId: row.warehouseId ?? null,
      warehouseName: row.warehouseName ?? null,
      productionDate: row.productionDate ?? null,
      receivedDate: row.receivedDate ?? null,
      qcHeldQty: Number(row.qcHeldQty) || 0,
      qualityCertificateRef: row.qualityCertificateRef ?? null,
      createdAt: row.createdAt,
    }));
  }

  public getProductionOrder(id: string): ProductionOrder {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.orders.execute', 'manufacturing.quality.view']);
    const order = this.getOrderInternal(id);
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);
    return order;
  }

  public async createProductionOrder(input: CreateProductionOrderDTO): Promise<ProductionOrder> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAction(MFG_PERM.create);
    // A retried submit carries the same key: return the order created by the
    // first attempt instead of inserting a duplicate. Scoped to the creator so
    // a guessed key cannot reveal another user's order.
    const idempotencyKey = input.idempotencyKey?.trim() || null;
    if (idempotencyKey) {
      const prior = this.ctx.db.query<{ id: string }>(
        'SELECT id FROM production_orders WHERE idempotency_key = ? AND created_by = ?',
        [idempotencyKey, actor.id],
      )[0];
      if (prior) return this.getProductionOrder(prior.id);
    }
    if (!input.productId) throw new Error('يجب اختيار المنتج.');
    if (!input.bomId) throw new Error('يجب اختيار BOM.');
    if (!(input.quantity > 0)) throw new Error('كمية الإنتاج يجب أن تكون أكبر من صفر.');
    assertDate(input.startDate, 'تاريخ البدء');
    assertDate(input.dueDate, 'تاريخ الاستحقاق');
    if (input.startDate && input.dueDate && input.dueDate < input.startDate) {
      throw new Error('تاريخ الاستحقاق يجب أن يكون بعد تاريخ البدء.');
    }

    const product = this.ctx.db.query<any>(
      `SELECT id, name, product_type AS productType, base_unit AS baseUnit, custom_unit AS customUnit,
              sell_unit AS sellUnit, meters_per_box AS metersPerBox, pieces_per_box AS piecesPerBox
       FROM products WHERE id = ?`, [input.productId]
    )[0];
    if (!product) throw new Error('المنتج المحدد غير موجود.');
    // منع اختلاف الوحدات: كمية الإنتاج بوحدة المنتج المعتمدة في Master Units.
    const unitGuard = new UnitConsistencyService();
    unitGuard.assertCompatible('أمر الإنتاج', product, unitGuard.productUnit(product), product.name);
    const bom = this.boms.getBom(input.bomId);
    if (bom.productId !== input.productId) throw new Error('BOM لا يتبع المنتج المحدد.');
    if (bom.status !== 'ACTIVE') throw new Error('يجب تفعيل BOM قبل إنشاء أمر الإنتاج.');
    const priority = input.priority || 'MEDIUM';
    if (!PRIORITIES.includes(priority)) throw new Error('أولوية أمر الإنتاج غير صالحة.');

    const branchId = input.branchId || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);

    let warehouseId: string | null | undefined = input.warehouseId;
    if (warehouseId) {
      const warehouseBranch = this.ctx.branchAccess.requireWarehouseAccess(warehouseId, actor);
      if (warehouseBranch !== branchId) throw new Error('المخزن لا يتبع الفرع المحدد.');
    } else {
      warehouseId = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM warehouses WHERE branch_id = ? ORDER BY is_default DESC, id ASC LIMIT 1`,
        [branchId]
      )[0]?.id || null;
    }
    if (!warehouseId) throw new Error('لا يوجد مخزن مرتبط بالفرع.');

    // Optional make-to-order link back to the sales order / order item.
    let salesOrderId = input.salesOrderId?.trim() || null;
    const orderItemId = input.orderItemId?.trim() || null;
    let customerId = input.customerId?.trim() || null;
    if (salesOrderId) {
      const salesOrder = this.ctx.db.query<{ id: string; customerId: string; branchId: string | null; status: string }>(
        `SELECT id, customer_id AS customerId, branch_id AS branchId, status FROM orders WHERE id = ?`,
        [salesOrderId]
      )[0];
      if (!salesOrder) throw new Error('أمر البيع المحدد غير موجود.');
      if (salesOrder.status === 'CANCELLED') throw new Error('لا يمكن إنتاج أمر بيع ملغى.');
      if (salesOrder.branchId && salesOrder.branchId !== branchId) {
        throw new Error('أمر البيع لا يتبع الفرع المحدد.');
      }
      customerId = customerId || salesOrder.customerId || null;
    }
    if (orderItemId) {
      const item = this.ctx.db.query<{ id: string; orderId: string }>(
        `SELECT id, order_id AS orderId FROM order_items WHERE id = ?`,
        [orderItemId]
      )[0];
      if (!item) throw new Error('عنصر أمر البيع المحدد غير موجود.');
      if (salesOrderId && item.orderId !== salesOrderId) {
        throw new Error('عنصر أمر البيع لا يتبع أمر البيع المحدد.');
      }
      salesOrderId = salesOrderId || item.orderId;
      if (!salesOrderId) throw new Error('تعذر تحديد أمر البيع لعنصر الإنتاج.');
      const linked = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM production_orders WHERE order_item_id = ? AND status != 'CANCELLED'`,
        [orderItemId]
      )[0];
      if (linked) throw new Error('يوجد أمر إنتاج نشط مرتبط بهذا العنصر بالفعل.');
    }
    const notes = input.notes === undefined ? null : (input.notes?.trim() || null);
    const approvalStatus = input.requiresApproval ? 'PENDING' : 'NONE';

    // نطاق الشركة/الموقع/المشروع — يُشتق من الفرع ما لم يُحدَّد موقع صريح.
    const siteService = new SiteService();
    const siteContext = siteService.getBranchSiteContext(branchId);
    const companyId = siteContext.companyId;
    let siteId = siteContext.siteId;
    if (input.siteId?.trim()) {
      const requestedSite = siteService.resolveSiteScope(input.siteId.trim());
      if (!requestedSite || !requestedSite.isActive) throw new Error('الموقع المحدد غير موجود أو غير نشط.');
      if (companyId && requestedSite.companyId !== companyId) throw new Error('الموقع المحدد يتبع شركة أخرى.');
      if (requestedSite.branchId && requestedSite.branchId !== branchId) {
        throw new Error('الموقع المحدد لا يتبع فرع أمر الإنتاج.');
      }
      siteId = input.siteId.trim();
    }
    // Acceptance: no production order without a valid (ACTIVE) plant.
    if (!siteId) throw new Error('لا يمكن إنشاء أمر إنتاج دون مصنع صالح — لا يوجد موقع إنتاج نشط لهذا الفرع.');
    siteService.assertPlantUsableForProduction(siteId);
    let projectId: string | null = null;
    if (input.projectId?.trim()) {
      const project = this.ctx.db.query<{ id: string; companyId: string | null }>(
        'SELECT id, company_id AS companyId FROM projects WHERE id = ?', [input.projectId.trim()]
      )[0];
      if (!project) throw new Error('المشروع المحدد غير موجود.');
      if (companyId && project.companyId && project.companyId !== companyId) {
        throw new Error('المشروع يتبع شركة أخرى — أنشئ أمر الإنتاج من فرع الشركة المالكة.');
      }
      projectId = project.id;
    }

    const id = `po_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const orderNumber = this.ctx.db.nextNumber ? this.ctx.db.nextNumber('PO') : `PO-${Date.now()}`;
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO production_orders (id, order_number, product_id, bom_id, quantity, status, priority, start_date, due_date, branch_id, warehouse_id, company_id, site_id, project_id, sales_order_id, order_item_id, customer_id, notes, approval_status, created_by, created_at, updated_at, idempotency_key)
         VALUES (?, ?, ?, ?, ?, 'PLANNED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, orderNumber, input.productId, input.bomId, input.quantity, priority, input.startDate || null, input.dueDate || null, branchId, warehouseId, companyId, siteId, projectId, salesOrderId, orderItemId, customerId, notes, approvalStatus, actor.id, now, now, idempotencyKey]
      );
      // Multi-level BOM explosion: components with their own ACTIVE BOM are
      // recursively broken down into leaf materials, aggregated per product
      // and expressed in each component's base stock unit.
      const requirements = this.boms.getBomLeafRequirements(input.bomId, input.quantity);
      for (const requirement of requirements) {
        db.run(
          `INSERT INTO production_order_materials (id, order_id, product_id, planned_qty, consumed_qty, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 0, 'PENDING', ?, ?)`,
          [
            `pom_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, requirement.componentProductId,
            requirement.quantity, now, now,
          ]
        );
      }
      const inputOps = input.operations || [];
      // Routing fallback: when the caller did not pass explicit operations,
      // prefer the assigned standalone route, then the legacy BOM template.
      const assignedRouteOperations = this.routes.loadActiveAssignedOperations(input.bomId);
      const opRows = inputOps.length > 0
        ? inputOps.map((operation) => ({ workCenterId: operation.workCenterId, plannedMinutes: operation.plannedMinutes || 0 }))
        : assignedRouteOperations
          ? assignedRouteOperations.map((operation) => ({
              workCenterId: operation.workCenterId,
              plannedMinutes: Math.round(((Number(operation.setupMinutes) || 0) + (Number(operation.minutesPerUnit) || 0) * input.quantity) * 100) / 100,
              operationName: operation.operationName || null,
              qcPoints: operation.qcPoints || null,
              manufacturingRouteOperationId: operation.id,
            }))
          : this.boms.loadBomOperations(input.bomId).map((operation) => ({
              workCenterId: operation.workCenterId,
              plannedMinutes: Math.round((Number(operation.minutesPerUnit) || 0) * input.quantity * 100) / 100,
              operationName: operation.operationName || null,
              qcPoints: operation.qcPoints || null,
              bomOperationId: operation.id || null,
            }));
      opRows.forEach((operation, index) => {
        const workCenter = this.ctx.db.query<{ id: string; branchId: string | null; siteId: string | null }>(
          `SELECT id, branch_id AS branchId, site_id AS siteId FROM work_centers WHERE id = ?`, [operation.workCenterId]
        )[0];
        if (!workCenter) throw new Error('مركز العمل المحدد غير موجود.');
        assertWorkCenterEligible(this.ctx, operation.workCenterId, {
          skillRequired: (operation as any).skillRequired,
          operators: (operation as any).laborCount,
        });
        if (workCenter.branchId && workCenter.branchId !== branchId) {
          throw new Error('مركز العمل لا يتبع فرع أمر الإنتاج.');
        }
        // Cross-factory work centers require an explicit transfer permission.
        if (workCenter.siteId && siteId && workCenter.siteId !== siteId) {
          if (!PermissionService.can(actor, 'manufacturing.workcenters.transfer')) {
            throw new Error('مركز العمل يتبع مصنعًا آخر — نقله لأمر إنتاج هذا المصنع يتطلب صلاحية نقل مراكز العمل (manufacturing.workcenters.transfer).');
          }
        }
        db.run(
          `INSERT INTO production_order_operations
            (id, order_id, work_center_id, sequence, planned_minutes, actual_minutes, status,
             operation_name, qc_points, bom_operation_id, manufacturing_route_operation_id,
             created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, 'PENDING', ?, ?, ?, ?, ?, ?)`,
          [
            `pop_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, operation.workCenterId,
            index, operation.plannedMinutes || 0,
            (operation as any).operationName || null, (operation as any).qcPoints || null,
            (operation as any).bomOperationId || null, (operation as any).manufacturingRouteOperationId || null,
            now, now,
          ]
        );
      });
      this.ctx.audit('إنشاء أمر إنتاج', id, { productId: input.productId, bomId: input.bomId, quantity: input.quantity }, {
        entityType: 'PRODUCTION_ORDER',
        siteId,
        after: { productId: input.productId, bomId: input.bomId, quantity: input.quantity, status: 'PLANNED', approvalStatus },
      });
    });
    const created = this.getProductionOrder(id);
    if (created.salesOrderId) this.syncLinkedSalesOrderStatus(created.salesOrderId);
    return created;
  }

  public async releaseOrder(id: string): Promise<ProductionOrder> {
    this.ctx.guardWrites();
    this.ctx.requireAction(MFG_PERM.release);
    const order = this.getProductionOrder(id);
    if (order.status !== 'PLANNED') throw new Error('لا يمكن إصدار أمر إنتاج إلا إذا كان مخططاً.');
    if (order.approvalStatus === 'PENDING') throw new Error('أمر الإنتاج بانتظار الاعتماد.');
    if (order.approvalStatus === 'REJECTED') throw new Error('أمر الإنتاج مرفوض — أعد طلب الاعتماد أولاً.');
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE production_orders SET status = 'RELEASED', updated_at = ? WHERE id = ?`,
        [now, id]
      );
      this.reserveMaterialsForOrder(db, order, now);
      this.ctx.audit('إصدار أمر إنتاج', id, undefined, {
        entityType: 'PRODUCTION_ORDER',
        siteId: order.siteId,
        before: { status: order.status, approvalStatus: order.approvalStatus },
        after: { status: 'RELEASED', reserved: true },
        approvalReference: order.approvedAt ? `PO-APPROVAL:${order.orderNumber}:${order.approvedAt}` : undefined,
      });
    });
    return this.getProductionOrder(id);
  }

  /**
   * Edit scheduling fields of a PLANNED order: priority, dates and notes.
   * Product/BOM/quantity are immutable once planned — cancel and recreate to
   * change the production basis (materials are already exploded from them).
   */
  public updateProductionOrder(id: string, input: UpdateProductionOrderDTO): ProductionOrder {
    this.ctx.guardWrites();
    this.ctx.requireAction(MFG_PERM.update);
    const order = this.getProductionOrder(id);
    assertRowVersion(this.ctx.db, 'production_orders', id, input.expectedVersion);
    if (order.status !== 'PLANNED') throw new Error('لا يمكن تعديل أمر إنتاج إلا إذا كان مخططاً.');
    if (order.approvalStatus === 'PENDING') throw new Error('أمر الإنتاج بانتظار الاعتماد — لا يمكن تعديله الآن.');

    const updates: string[] = [];
    const params: Array<any> = [];
    if (input.priority !== undefined) {
      if (!PRIORITIES.includes(input.priority)) throw new Error('أولوية أمر الإنتاج غير صالحة.');
      updates.push('priority = ?'); params.push(input.priority);
    }
    const effectiveStart = input.startDate !== undefined ? input.startDate : order.startDate;
    const effectiveDue = input.dueDate !== undefined ? input.dueDate : order.dueDate;
    if (input.startDate !== undefined || input.dueDate !== undefined) {
      assertDate(effectiveStart, 'تاريخ البدء');
      assertDate(effectiveDue, 'تاريخ الاستحقاق');
      if (effectiveStart && effectiveDue && effectiveDue < effectiveStart) {
        throw new Error('تاريخ الاستحقاق يجب أن يكون بعد تاريخ البدء.');
      }
      updates.push('start_date = ?'); params.push(effectiveStart || null);
      updates.push('due_date = ?'); params.push(effectiveDue || null);
    }
    if (input.notes !== undefined) {
      updates.push('notes = ?'); params.push(input.notes?.trim() || null);
    }
    if (updates.length === 0) return order;
    updates.push('updated_at = ?'); params.push(new Date().toISOString());
    params.push(id);
    this.ctx.db.run(`UPDATE production_orders SET ${updates.join(', ')} WHERE id = ?`, params);
    const updated = this.getProductionOrder(id);
    this.ctx.audit('تعديل أمر إنتاج', id, { fields: Object.keys(input) }, {
      entityType: 'PRODUCTION_ORDER',
      siteId: updated.siteId ?? order.siteId,
      before: { priority: order.priority, startDate: order.startDate, dueDate: order.dueDate, notes: order.notes },
      after: { priority: updated.priority, startDate: updated.startDate, dueDate: updated.dueDate, notes: updated.notes },
    });
    return updated;
  }

  /** Send a planned order for approval (or re-request after rejection). */
  public requestOrderApproval(id: string): ProductionOrder {
    this.ctx.guardWrites();
    this.ctx.requireAction(MFG_PERM.update);
    const order = this.getProductionOrder(id);
    if (order.status !== 'PLANNED') throw new Error('لا يمكن طلب اعتماد إلا لأمر مخطط.');
    if (order.approvalStatus === 'APPROVED') throw new Error('أمر الإنتاج معتمد بالفعل.');
    if (order.approvalStatus === 'PENDING') throw new Error('طلب الاعتماد موجود بالفعل.');
    this.ctx.db.run(
      `UPDATE production_orders SET approval_status = 'PENDING', rejection_reason = NULL, updated_at = ? WHERE id = ?`,
      [new Date().toISOString(), id]
    );
    this.ctx.audit('طلب اعتماد أمر إنتاج', id, undefined, {
      entityType: 'PRODUCTION_ORDER',
      siteId: order.siteId,
      before: { approvalStatus: order.approvalStatus },
      after: { approvalStatus: 'PENDING' },
    });
    return this.getProductionOrder(id);
  }

  /** Approve a pending order. The approver must differ from the creator. */
  public approveProductionOrder(id: string, overrideReason?: string): ProductionOrder {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAction(MFG_PERM.approve);
    const order = this.getProductionOrder(id);
    if (order.status !== 'PLANNED') throw new Error('لا يمكن اعتماد إلا أمراً مخططاً.');
    if (order.approvalStatus !== 'PENDING') throw new Error('لا يوجد طلب اعتماد بانتظار القرار.');
    if (order.createdBy && order.createdBy === actor.id) {
      throw new Error('لا يمكن اعتماد أمر إنتاج أنشأته بنفسك.');
    }
    this.ctx.enforceSod({
      recordType: MFG_SOD.orderApprove.recordType,
      recordId: id,
      duty: MFG_SOD.orderApprove.duty,
      priors: [{ duty: MFG_SOD.orderCreate.duty, userId: order.createdBy }],
      overrideReason,
    });
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE production_orders SET approval_status = 'APPROVED', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?`,
      [actor.id, now, now, id]
    );
    this.ctx.audit('اعتماد أمر إنتاج', id, { approvedBy: actor.id }, {
      entityType: 'PRODUCTION_ORDER',
      siteId: order.siteId,
      before: { approvalStatus: order.approvalStatus, approvedBy: order.approvedBy ?? null },
      after: { approvalStatus: 'APPROVED', approvedBy: actor.id, approvedAt: now },
      approvalReference: `PO-APPROVAL:${order.orderNumber}:${now}`,
    });
    return this.getProductionOrder(id);
  }

  /** Reject a pending approval request with a reason. */
  public rejectProductionOrder(id: string, reason?: string): ProductionOrder {
    this.ctx.guardWrites();
    this.ctx.requireAction(MFG_PERM.approve);
    const order = this.getProductionOrder(id);
    if (order.status !== 'PLANNED') throw new Error('لا يمكن رفض إلا أمراً مخططاً.');
    if (order.approvalStatus !== 'PENDING') throw new Error('لا يوجد طلب اعتماد بانتظار القرار.');
    this.ctx.enforceSod({
      recordType: MFG_SOD.orderApprove.recordType,
      recordId: id,
      duty: MFG_SOD.orderApprove.duty,
      priors: [{ duty: MFG_SOD.orderCreate.duty, userId: order.createdBy }],
      overrideReason: reason,
    });
    this.ctx.db.run(
      `UPDATE production_orders SET approval_status = 'REJECTED', rejection_reason = ?, updated_at = ? WHERE id = ?`,
      [(reason || '').trim() || null, new Date().toISOString(), id]
    );
    this.ctx.audit('رفض أمر إنتاج', id, { reason: reason || null }, {
      entityType: 'PRODUCTION_ORDER',
      siteId: order.siteId,
      before: { approvalStatus: order.approvalStatus },
      after: { approvalStatus: 'REJECTED', rejectionReason: (reason || '').trim() || null },
      reason: (reason || '').trim() || 'رفض اعتماد أمر إنتاج',
    });
    return this.getProductionOrder(id);
  }

  /**
   * Reserve available stock for a released order's material requirements.
   * Reservations live on warehouse_stock.reserved_m2 so other orders cannot
   * consume them; issuing later draws the reservation down first.
   */
  private reserveMaterialsForOrder(db: any, order: ProductionOrder, now: string): void {
    if (!order.warehouseId) return;
    const atpLeft = new Map<string, number>();
    const productReserves = new Map<string, number>();
    for (const material of order.materials) {
      const need = Math.round((material.plannedQty - material.consumedQty - (material.reservedQty || 0)) * 1e6) / 1e6;
      if (need <= 0) continue;
      if (!atpLeft.has(material.productId)) {
        const stock: any = db.query(
          `SELECT quantity_m2 AS quantityM2, reserved_m2 AS reservedM2 FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
          [order.warehouseId, material.productId]
        )[0];
        const onHand = Number(stock?.quantityM2 || 0);
        const reserved = Number(stock?.reservedM2 || 0);
        atpLeft.set(material.productId, Math.max(0, onHand - reserved));
      }
      const take = Math.min(need, atpLeft.get(material.productId)!);
      if (take <= 0) continue;
      atpLeft.set(material.productId, atpLeft.get(material.productId)! - take);
      productReserves.set(material.productId, (productReserves.get(material.productId) || 0) + take);
      db.run(
        `UPDATE production_order_materials SET reserved_qty = reserved_qty + ?, updated_at = ? WHERE id = ?`,
        [take, now, material.id]
      );
    }
    for (const [productId, total] of productReserves) {
      db.run(
        `UPDATE warehouse_stock SET reserved_m2 = reserved_m2 + ?, last_updated = ? WHERE warehouse_id = ? AND product_id = ?`,
        [total, now, order.warehouseId, productId]
      );
    }
  }

  /** Release all remaining material reservations of an order (cancel path). */
  private releaseMaterialReservations(db: any, order: ProductionOrder, now: string): void {
    if (!order.warehouseId) return;
    const productReleases = new Map<string, number>();
    for (const material of order.materials) {
      const reserved = Math.round((Number(material.reservedQty) || 0) * 1e6) / 1e6;
      if (reserved <= 0) continue;
      productReleases.set(material.productId, (productReleases.get(material.productId) || 0) + reserved);
      db.run(
        `UPDATE production_order_materials SET reserved_qty = 0, updated_at = ? WHERE id = ?`,
        [now, material.id]
      );
    }
    for (const [productId, total] of productReleases) {
      db.run(
        `UPDATE warehouse_stock SET reserved_m2 = MAX(0, reserved_m2 - ?), last_updated = ? WHERE warehouse_id = ? AND product_id = ?`,
        [total, now, order.warehouseId, productId]
      );
    }
  }

  /**
   * Issue `qty` of a material from stock, consuming this order's reservation
   * first and releasing the reserved share from warehouse_stock.reserved_m2.
   * Must run inside a financial transaction.
   */
  private issueMaterialStock(db: any, actorId: string, order: ProductionOrder, material: ProductionOrderMaterial, qty: number, now: string, reason: string): void {
    const warehouseId = order.warehouseId!;
    const reservedUsed = Math.min(Number(material.reservedQty || 0), qty);
    const stock: any = db.query(
      `SELECT quantity_m2 AS quantityM2, reserved_m2 AS reservedM2 FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
      [warehouseId, material.productId]
    )[0];
    const onHand = Number(stock?.quantityM2 || 0);
    const reservedTotal = Number(stock?.reservedM2 || 0);
    // Usable = unreserved stock + this order's own reservation share.
    // Physical stock is a hard ceiling: a reservation can never cover units
    // that are no longer on the shelf.
    if (onHand + 1e-6 < qty || onHand - reservedTotal + reservedUsed + 1e-6 < qty) {
      throw new Error(`الرصيد المتاح من ${material.productName || material.productId} غير كافٍ للصرف.`);
    }
    // Freeze the actual issue cost on the immutable transaction: FIFO layer
    // cost when the FIFO costing method is active, otherwise the product's
    // current cost price. computeOrderCost reads these stored values so later
    // price changes never rewrite history. planFifo reconciles layers against
    // warehouse_stock.quantity_m2, so it must run BEFORE the stock decrement.
    const fifoEnabled = InventoryCostingService.costingMethod(db) === 'FIFO';
    const fifoPlan = fifoEnabled
      ? InventoryCostingService.planFifo(db, material.productId, warehouseId, qty)
      : null;
    const unitCost = fifoPlan?.unitCost ?? (Number(
      db.query(`SELECT cost_price AS costPrice FROM products WHERE id = ?`, [material.productId])[0]?.costPrice || 0
    ) / 100);
    const totalCost = fifoPlan ? fifoPlan.totalCost : qty * unitCost;
    db.run(
      `UPDATE warehouse_stock SET quantity_m2 = quantity_m2 - ?, reserved_m2 = MAX(0, reserved_m2 - ?), last_updated = ? WHERE warehouse_id = ? AND product_id = ?`,
      [qty, reservedUsed, now, warehouseId, material.productId]
    );
    InventoryLocationStockService.release(db, {
      warehouseId,
      productId: material.productId,
      quantity: qty,
      actorId,
      reason,
    });
    const txId = `itx_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const txNumber = db.nextNumber('INV');
    db.run(
      `INSERT INTO inventory_transactions (id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id, notes, performed_by, created_at)
       VALUES (?, ?, 'ADJUSTMENT_SUB', ?, ?, ?, 0, ROUND(?*100), ROUND(?*100), 'PRODUCTION_ORDER', ?, ?, ?, ?)`,
      [txId, txNumber, material.productId, warehouseId, qty, unitCost, totalCost, order.id, reason, actorId, now]
    );
    new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', txId, 'CREATE');
    if (fifoPlan) InventoryCostingService.consumeFifo(db, txId, fifoPlan);
    // Lot genealogy: record which cost layers (→ GRN / supplier / raw batch)
    // fed this issue so finished batches can be traced back to suppliers.
    if (fifoPlan) {
      for (const allocation of fifoPlan.allocations) {
        const layer: any = db.query(
          `SELECT batch_id AS batchId, goods_receipt_id AS goodsReceiptId,
                  purchase_invoice_id AS purchaseId, supplier_id AS supplierId
           FROM inventory_cost_layers WHERE id = ?`,
          [allocation.layerId]
        )[0];
        db.run(
          `INSERT INTO material_issue_lots
            (id, production_order_id, order_material_id, inventory_transaction_id,
             component_product_id, quantity, unit_cost, cost_layer_id,
             goods_receipt_id, purchase_id, supplier_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `mil_${uuidv4().replace(/-/g, '').slice(0, 12)}`, order.id, material.id, txId,
            material.productId, allocation.quantity, allocation.unitCost, allocation.layerId,
            layer?.goodsReceiptId || null, layer?.purchaseId || null, layer?.supplierId || null, now,
          ]
        );
      }
    } else {
      db.run(
        `INSERT INTO material_issue_lots
          (id, production_order_id, order_material_id, inventory_transaction_id,
           component_product_id, quantity, unit_cost, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `mil_${uuidv4().replace(/-/g, '').slice(0, 12)}`, order.id, material.id, txId,
          material.productId, qty, unitCost, now,
        ]
      );
    }
    // Automatic cost transfer: materials leave inventory (1104) into
    // work-in-process (1205) at the frozen issue value. Idempotent per
    // transaction id; skipped for zero-value issues.
    if (totalCost > 0.004) {
      postLedgerEntry(db.getDatabase(), {
        date: localDateString(),
        description: `صرف مواد لأمر إنتاج ${order.orderNumber}: ${material.productName || material.productId}`,
        referenceType: 'PRODUCTION_ISSUE',
        referenceId: txId,
        createdBy: actorId,
        branchId: order.branchId || null,
        accountMappingScope: this.getAccountMappingScope(order.id, material.productId),
        lines: [
          { accountCode: '1205', debit: totalCost, credit: 0 },
          { accountCode: '1104', debit: 0, credit: totalCost },
        ],
      });
    }
    if (reservedUsed > 0) {
      db.run(
        `UPDATE production_order_materials SET reserved_qty = MAX(0, reserved_qty - ?), updated_at = ? WHERE id = ?`,
        [reservedUsed, now, material.id]
      );
    }
  }

  /**
   * Capitalize accumulated direct labor, industrial overhead and outsourced
   * (subcontract) service cost into finished goods when an order completes:
   * Dr 1104 (inventory) / Cr 5202 (wages) + Cr 5206 (overhead) +
   * Cr 5217 (خدمات التشغيل الخارجي / مقاولو الباطن). Idempotent per order via
   * reference_type/reference_id; skipped when the total is zero. Runs inside
   * the caller's financial transaction so completion and posting stay atomic.
   */
  private postCompletionCostToLedger(db: any, actorId: string, order: ProductionOrder): void {
    const laborRows: Array<{ actualMinutes: number; costPerHour: number; overheadPerHour: number }> = db.query(
      `SELECT op.actual_minutes AS actualMinutes,
              wc.cost_per_hour AS costPerHour,
              wc.overhead_per_hour AS overheadPerHour
       FROM production_order_operations op
       JOIN work_centers wc ON wc.id = op.work_center_id
       WHERE op.order_id = ?`,
      [order.id]
    );
    const round2 = (value: number) => Math.round(value * 100) / 100;
    const credits: Array<{ accountCode: string; amount: number }> = [];
    const labor = round2(laborRows.reduce(
      (sum, row) => sum + (Number(row.actualMinutes) || 0)
        * (Number(row.costPerHour) || 0) / 100 / 60,
      0
    ));
    const overhead = round2(laborRows.reduce(
      (sum, row) => sum + (Number(row.actualMinutes) || 0)
        * (Number(row.overheadPerHour) || 0) / 100 / 60,
      0
    ));
    // تكلفة الخدمات الخارجية: مجموع total_cost (بالصغرى ÷ 100) لعقود التشغيل
    // الخارجي المستلمة/المغلقة لهذا الأمر — تُرسمل مع العمالة والتكاليف غير
    // المباشرة على حساب المخزون 1104 بدائن 5217 (5210 محجوز لحساب المياه).
    let subcontract = 0;
    try {
      const subcontractRow = (db.query(
        `SELECT COALESCE(SUM(total_cost), 0) / 100.0 AS cost
         FROM manufacturing_subcontracts
         WHERE production_order_id = ? AND status IN ('RECEIVED', 'CLOSED')`,
        [order.id]
      ) as Array<{ cost: number }>)[0];
      subcontract = round2(Math.max(0, Number(subcontractRow?.cost || 0)));
    } catch { /* جدول عقود التشغيل الخارجي غير متاح — تبقى التكلفة صفراً */ }
    if (labor > 0.004) credits.push({ accountCode: '5202', amount: labor });
    if (overhead > 0.004) credits.push({ accountCode: '5206', amount: overhead });
    if (subcontract > 0.004) credits.push({ accountCode: '5217', amount: subcontract });
    // يُرحَّل القيد طالما وُجد أي مكوّن تكلفة (عمالة/فوقية/خدمات خارجية)، حتى
    // لو لم توجد دقائق مسعّرة إطلاقاً.
    const total = round2(credits.reduce((sum, line) => sum + line.amount, 0));
    if (total <= 0.004) return;
    postLedgerEntry(db.getDatabase(), {
      date: localDateString(),
      description: subcontract > 0.004
        ? `تكلفة عمالة وفوقية وخدمات تشغيل خارجي لأمر إنتاج ${order.orderNumber}`
        : `تكلفة عمالة وفوقية لأمر إنتاج ${order.orderNumber}`,
      referenceType: 'PRODUCTION_COMPLETION_COST',
      referenceId: order.id,
      createdBy: actorId,
      branchId: order.branchId || null,
      companyId: order.companyId ?? undefined,
      accountMappingScope: this.getAccountMappingScope(order.id, order.productId),
      lines: [
        { accountCode: '1104', debit: total, credit: 0, costCenterId: order.costCenterId ?? undefined },
        ...credits.map((line) => ({ accountCode: line.accountCode, debit: 0, credit: line.amount })),
      ],
    });
  }

  /** Link a released production order to an operations shift without starting it. */
  public assignOrderToShift(orderId: string, operationShiftId: string | null): ProductionOrder {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute']);
    const order = this.getProductionOrder(orderId);
    if (operationShiftId) {
      const shift = this.ctx.db.query<{ branchId: string; status: string }>(
        'SELECT branch_id AS branchId, status FROM operation_shifts WHERE id = ?',
        [operationShiftId]
      )[0];
      if (!shift) throw new Error('وردية التشغيل غير موجودة.');
      if (shift.branchId !== order.branchId) throw new Error('وردية التشغيل لا تتبع فرع أمر الإنتاج.');
      if (!['OPEN', 'HANDOVER_PENDING'].includes(shift.status)) {
        throw new Error('يمكن ربط أمر الإنتاج بوردية تشغيل مفتوحة فقط.');
      }
    }
    this.ctx.db.run(
      'UPDATE production_orders SET operation_shift_id = ?, updated_at = ? WHERE id = ?',
      [operationShiftId, new Date().toISOString(), orderId]
    );
    this.ctx.audit('ربط أمر إنتاج بوردية تشغيل', orderId, { operationShiftId });
    return this.getProductionOrder(orderId);
  }

  public startOrder(id: string, operationShiftId?: string | null): ProductionOrder {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute']);
    const order = this.getProductionOrder(id);
    if (order.status !== 'RELEASED') throw new Error('لا يمكن بدء أمر إنتاج إلا بعد إصداره.');
    if (operationShiftId != null) this.assignOrderToShift(id, operationShiftId);
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE production_orders SET status = 'IN_PROGRESS', start_date = COALESCE(start_date, ?), updated_at = ? WHERE id = ?`,
      [localDateString(), now, id]
    );
    // Only the first pending operation enters IN_PROGRESS; the rest start
    // one-by-one through startOperation as the sequence advances.
    this.ctx.db.run(
      `UPDATE production_order_operations SET status = 'IN_PROGRESS', started_at = COALESCE(started_at, ?), updated_at = ?
       WHERE id = (
         SELECT id FROM production_order_operations
         WHERE order_id = ? AND status = 'PENDING'
         ORDER BY sequence, created_at LIMIT 1
       )`,
      [now, now, id]
    );
    this.ctx.audit('بدء أمر إنتاج', id, undefined, {
      entityType: 'PRODUCTION_ORDER',
      siteId: order.siteId,
      before: { status: order.status },
      after: { status: 'IN_PROGRESS' },
    });
    const started = this.getProductionOrder(id);
    if (started.salesOrderId) this.syncLinkedSalesOrderStatus(started.salesOrderId);
    return started;
  }

  /**
   * Start a single pending operation. Sequence is enforced: every earlier
   * operation must be COMPLETED or SKIPPED first. Starting the next pending
   * operation is also done automatically when the previous one completes.
   */
  public startOperation(operationId: string): ProductionOrderOperation {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute']);
    const operation = this.ctx.db.query<ProductionOrderOperation>(
      `SELECT * FROM production_order_operations WHERE id = ?`,
      [operationId]
    )[0];
    if (!operation) throw new Error('العملية غير موجودة.');
    const order = this.getProductionOrder(operation.orderId);
    if (order.status !== 'IN_PROGRESS') throw new Error('لا يمكن تشغيل عملية إلا أثناء تنفيذ الأمر.');
    if (operation.status !== 'PENDING') throw new Error('العملية ليست بانتظار التشغيل.');
    const blockers = this.ctx.db.query<{ count: number }>(
      `SELECT COUNT(*) AS count FROM production_order_operations
       WHERE order_id = ? AND sequence < ? AND status NOT IN ('COMPLETED', 'SKIPPED')`,
      [operation.orderId, operation.sequence]
    )[0];
    if (Number(blockers?.count || 0) > 0) {
      throw new Error('يجب إكمال العمليات السابقة أولاً.');
    }
    assertHseWorkAuthorization(this.ctx, {
      workCenterId: operation.workCenterId,
      employeeId: operation.operatorId ?? undefined,
    });
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE production_order_operations SET status = 'IN_PROGRESS', started_at = COALESCE(started_at, ?), updated_at = ? WHERE id = ?`,
      [now, now, operationId]
    );
    this.ctx.audit('تشغيل عملية إنتاج', operationId, undefined, {
      entityType: 'PRODUCTION_OPERATION',
      siteId: order.siteId,
      before: { status: operation.status },
      after: { status: 'IN_PROGRESS' },
    });
    return this.getOperation(operationId);
  }

  /** Skip a pending operation (e.g. not required for this batch). */
  public skipOperation(operationId: string, reason?: string): ProductionOrderOperation {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute']);
    const operation = this.ctx.db.query<ProductionOrderOperation>(
      `SELECT * FROM production_order_operations WHERE id = ?`,
      [operationId]
    )[0];
    if (!operation) throw new Error('العملية غير موجودة.');
    const order = this.getProductionOrder(operation.orderId);
    if (order.status !== 'IN_PROGRESS') throw new Error('لا يمكن تخطي عملية إلا أثناء تنفيذ الأمر.');
    if (operation.status !== 'PENDING') throw new Error('يمكن تخطي العمليات بانتظار التشغيل فقط.');
    // Mandatory inspection points cannot be skipped without an approved QC
    // exception (a CONDITIONAL check) or a passing check recorded on the operation.
    if (operation.qcPoints) {
      if (!reason?.trim()) throw new Error('سبب تخطي عملية بها فحص إلزامي مطلوب.');
      const approved = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM manufacturing_quality_checks
         WHERE production_order_id = ? AND operation_id = ? AND result IN ('PASS', 'CONDITIONAL')
         ORDER BY created_at DESC LIMIT 1`,
        [operation.orderId, operationId]
      )[0];
      if (!approved) throw new Error('لا يمكن تخطي فحص إلزامي دون استثناء معتمد من الجودة.');
    }
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE production_order_operations SET status = 'SKIPPED', completed_at = ?, updated_at = ? WHERE id = ?`,
      [now, now, operationId]
    );
    this.advanceNextOperation(operation.orderId, now);
    this.ctx.audit('تخطي عملية إنتاج', operationId, { reason: reason || null }, {
      entityType: 'PRODUCTION_OPERATION',
      before: { status: operation.status },
      after: { status: 'SKIPPED' },
      reason: (reason || '').trim() || 'تخطي عملية إنتاج',
    });
    return this.getOperation(operationId);
  }

  private advanceNextOperation(orderId: string, now: string): void {
    this.ctx.db.run(
      `UPDATE production_order_operations SET status = 'IN_PROGRESS', started_at = COALESCE(started_at, ?), updated_at = ?
       WHERE id = (
         SELECT id FROM production_order_operations
         WHERE order_id = ? AND status = 'PENDING'
         ORDER BY sequence, created_at LIMIT 1
       )`,
      [now, now, orderId]
    );
  }

  private getOperation(operationId: string): ProductionOrderOperation {
    return this.ctx.db.query<ProductionOrderOperation>(
      `SELECT o.*, w.name AS work_center_name, emp.full_name AS operator_name
       FROM production_order_operations o
       LEFT JOIN work_centers w ON w.id = o.work_center_id
       LEFT JOIN employees emp ON emp.id = o.operator_id
       WHERE o.id = ?`,
      [operationId]
    )[0];
  }

  /** Assign (or clear) the operator responsible for an operation. */
  public setOperationOperator(operationId: string, employeeId: string | null): ProductionOrderOperation {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute']);
    const operation = this.ctx.db.query<ProductionOrderOperation>(
      `SELECT * FROM production_order_operations WHERE id = ?`,
      [operationId]
    )[0];
    if (!operation) throw new Error('العملية غير موجودة.');
    if (employeeId) {
      const employee = this.ctx.db.query<{ id: string }>(`SELECT id FROM employees WHERE id = ?`, [employeeId])[0];
      if (!employee) throw new Error('الموظف المحدد غير موجود.');
    }
    this.ctx.db.run(
      `UPDATE production_order_operations SET operator_id = ?, updated_at = ? WHERE id = ?`,
      [employeeId || null, new Date().toISOString(), operationId]
    );
    this.ctx.audit('تعيين مشغل عملية إنتاج', operationId, { employeeId: employeeId || null });
    return this.getOperation(operationId);
  }

  public async completeOperation(operationId: string, actualMinutes: number): Promise<ProductionOrderOperation> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute']);
    const operation = this.ctx.db.query<ProductionOrderOperation>(
      `SELECT * FROM production_order_operations WHERE id = ?`,
      [operationId]
    )[0];
    if (!operation) throw new Error('العملية غير موجودة.');
    const order = this.getProductionOrder(operation.orderId);
    if (order.status !== 'IN_PROGRESS') throw new Error('لا يمكن إكمال عملية إلا أثناء تنفيذ الأمر.');
    if (operation.status !== 'IN_PROGRESS') throw new Error('يجب تشغيل العملية قبل إكمالها.');
    if (!Number.isFinite(actualMinutes) || actualMinutes < 0) throw new Error('الوقت الفعلي يجب أن يكون رقماً غير سالب.');

    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE production_order_operations SET status = 'COMPLETED', actual_minutes = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
        [actualMinutes, now, now, operationId]
      );
      // Job-ticket labor log: per-operator minutes keyed by work date so they
      // reconcile against HR attendance punches in the labor summary.
      if (operation.operatorId && actualMinutes > 0) {
        db.run(
          `INSERT INTO production_operation_labor (id, operation_id, employee_id, work_date, minutes, source, created_at)
           VALUES (?, ?, ?, ?, ?, 'OPERATION', ?)`,
          [`pol_${uuidv4().replace(/-/g, '').slice(0, 12)}`, operationId, operation.operatorId, localDateString(), actualMinutes, now]
        );
      }
      db.run(
        `UPDATE production_order_operations SET status = 'IN_PROGRESS', started_at = COALESCE(started_at, ?), updated_at = ?
         WHERE id = (
           SELECT id FROM production_order_operations
           WHERE order_id = ? AND status = 'PENDING'
           ORDER BY sequence, created_at LIMIT 1
         )`,
        [now, now, operation.orderId]
      );
      this.ctx.audit('إكمال عملية إنتاج', operationId, { actualMinutes }, {
        entityType: 'PRODUCTION_OPERATION',
        siteId: order.siteId,
        before: { status: operation.status, actualMinutes: operation.actualMinutes ?? 0 },
        after: { status: 'COMPLETED', actualMinutes },
      });
    });
    return this.getOperation(operationId);
  }

  /**
   * Issue materials to production: deducts the issued quantity from the
   * order warehouse immediately (stock + bin allocation + immutable inventory
   * transaction) and accumulates it on the material line. Completion later
   * only issues the remaining proportional share, so actual consumption —
   * not the plan — drives stock and cost.
   */
  public async consumeMaterial(materialId: string, quantity: number, options?: ConsumeMaterialOptions): Promise<ProductionOrderMaterial> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAction(MFG_PERM.issueMaterials);
    const material = this.ctx.db.query<ProductionOrderMaterial>(
      `SELECT * FROM production_order_materials WHERE id = ?`,
      [materialId]
    )[0];
    if (!material) throw new Error('مادة أمر الإنتاج غير موجودة.');
    const order = this.getProductionOrder(material.orderId);
    if (order.status !== 'IN_PROGRESS' && order.status !== 'RELEASED') {
      throw new Error('لا يمكن صرف مواد إلا أثناء تنفيذ أو إصدار الأمر.');
    }
    if (!Number.isFinite(quantity) || quantity < 0) throw new Error('كمية الصرف يجب أن تكون رقماً غير سالب.');
    if (!order.warehouseId) throw new Error('أمر الإنتاج غير مرتبط بمخزن.');

    // Operation / work center identity (must belong to this order).
    if (options?.operationId) {
      const op = this.ctx.db.query<{ workCenterId: string | null }>(
        'SELECT work_center_id AS workCenterId FROM production_order_operations WHERE id = ? AND order_id = ?',
        [options.operationId, order.id],
      )[0];
      if (!op) throw new Error('العملية المحددة لا تتبع أمر الإنتاج.');
      if (options.workCenterId && op.workCenterId && op.workCenterId !== options.workCenterId) {
        throw new Error('مركز العمل المحدد لا يطابق عملية الصرف.');
      }
    }
    // Barcode identity: a scanned code that resolves to another product is rejected.
    if (options?.barcode?.trim()) {
      const byBarcode = this.ctx.db.query<{ id: string }>('SELECT id FROM products WHERE barcode = ? LIMIT 1', [options.barcode.trim()])[0];
      if (byBarcode && byBarcode.id !== material.productId) throw new Error('الباركود الممسوح يخص منتجًا آخر غير هذه الخامة.');
    }

    const movement = this.resolveMovementContext(material, order, options, options?.backflush ? 'BACKFLUSH' : 'ISSUE', quantity);
    if (movement.expiryDate && movement.expiryDate.slice(0, 10) < localDateString()) {
      throw new Error(`الدفعة ${movement.lotRef ?? ''} منتهية الصلاحية (${movement.expiryDate.slice(0, 10)}) — لا يمكن صرفها.`);
    }

    const remaining = Math.max(0, Number(material.plannedQty) - Number(material.consumedQty));
    let consumed: number;
    if (quantity > remaining + 1e-6) {
      if (!options) {
        // Legacy behaviour kept for existing callers: silent clamp to planned.
        consumed = Math.min(material.plannedQty, material.consumedQty + quantity);
      } else if (options.overrideReason?.trim() && PermissionService.can(actor, 'manufacturing.orders.approve')) {
        consumed = material.consumedQty + quantity;
      } else {
        throw new Error('تجاوز الكمية المخططة يتطلب اعتمادًا (manufacturing.orders.approve) ومبررًا للتجاوز.');
      }
    } else {
      consumed = material.consumedQty + quantity;
    }
    const issueQty = Math.round((consumed - material.consumedQty) * 1e6) / 1e6;
    const status: ProductionMaterialStatus = consumed >= material.plannedQty ? 'CONSUMED' : 'ISSUED';
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      if (issueQty > 0) {
        this.issueMaterialStock(db, actor.id, order, material, issueQty, now, 'صرف مواد إنتاج');
        this.insertMaterialMovement(db, {
          orderId: order.id, materialId, movementType: options?.backflush ? 'BACKFLUSH' : 'ISSUE',
          operationId: options?.operationId ?? null, workCenterId: options?.workCenterId ?? null,
          warehouseId: movement.warehouseId, locationId: movement.locationId, lotRef: movement.lotRef,
          serialRef: options?.serialRef?.trim() || null, barcode: options?.barcode?.trim() || null,
          expiryDate: movement.expiryDate, quantity: issueQty, unitCost: movement.unitCost,
          idempotencyKey: movement.idempotencyKey, notes: options?.notes?.trim() || null, actorId: actor.id,
        });
      }
      db.run(
        `UPDATE production_order_materials SET consumed_qty = ?, status = ?, updated_at = ? WHERE id = ?`,
        [consumed, status, now, materialId]
      );
      this.ctx.audit('صرف مواد إنتاج', materialId, {
        quantity: issueQty, consumed, lot: movement.lotRef, warehouseId: movement.warehouseId, override: Boolean(options?.overrideReason),
      }, {
        entityType: 'PRODUCTION_ORDER_MATERIAL',
        siteId: order.siteId,
        before: { consumedQty: material.consumedQty, status: material.status },
        after: { consumedQty: consumed, status },
        reason: options?.overrideReason?.trim() || undefined,
        approvalReference: options?.overrideReason?.trim() ? `MATERIAL-OVERRIDE:${materialId}` : undefined,
      });
    });
    return this.ctx.db.query<ProductionOrderMaterial>(
      `SELECT m.*, p.name AS product_name
       FROM production_order_materials m
       LEFT JOIN products p ON p.id = m.product_id
       WHERE m.id = ?`,
      [materialId]
    )[0];
  }

  /** Resolves warehouse/location/lot (FEFO when no lot is given)/idempotency for one movement. */
  private resolveMovementContext(
    material: ProductionOrderMaterial,
    order: ProductionOrder,
    options: ConsumeMaterialOptions | ReturnMaterialOptions | undefined,
    movementType: string,
    quantity: number,
  ): { warehouseId: string; locationId: string | null; lotRef: string | null; expiryDate: string | null; idempotencyKey: string; unitCost: number } {
    const warehouseId = (options as any)?.warehouseId?.trim() || order.warehouseId!;
    const warehouse = this.ctx.db.query<{ branchId: string | null }>(
      'SELECT branch_id AS branchId FROM warehouses WHERE id = ?', [warehouseId],
    )[0];
    if (!warehouse) throw new Error('المخزن المحدد غير موجود.');
    if (warehouse.branchId && order.branchId && warehouse.branchId !== order.branchId) {
      throw new Error('المخزن المحدد لا يتبع فرع أمر الإنتاج.');
    }
    const locationId = (options as any)?.locationId?.trim() || null;
    if (locationId) {
      const location = this.ctx.db.query<{ id: string }>(
        'SELECT id FROM warehouse_locations WHERE id = ? AND warehouse_id = ?', [locationId, warehouseId],
      )[0];
      if (!location) throw new Error('الموقع التخزيني المحدد لا يتبع المخزن.');
    }
    let lotRef = (options as any)?.lotRef?.trim() || null;
    let expiryDate = (options as ConsumeMaterialOptions)?.expiryDate?.trim() || null;
    let unitCost = 0;
    if (lotRef) {
      try {
        const batch = this.ctx.db.query<{ expiry: string | null; cost: number }>(
          'SELECT expiry_date AS expiry, COALESCE(cost_price, 0) AS cost FROM product_batches WHERE batch_number = ? AND product_id = ? LIMIT 1',
          [lotRef, material.productId],
        )[0];
        if (batch?.expiry) expiryDate = expiryDate || batch.expiry;
        unitCost = Number(batch?.cost) || 0;
      } catch { /* batches table optional */ }
    } else {
      // FEFO: earliest-expiring batch with stock in this warehouse.
      try {
        const batch = this.ctx.db.query<{ lot: string; expiry: string | null; cost: number }>(
          `SELECT batch_number AS lot, expiry_date AS expiry, COALESCE(cost_price, 0) AS cost FROM product_batches
           WHERE product_id = ? AND quantity > 0 AND (warehouse_id = ? OR warehouse_id IS NULL)
           ORDER BY CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END, expiry_date LIMIT 1`,
          [material.productId, warehouseId],
        )[0];
        if (batch?.lot) { lotRef = batch.lot; expiryDate = expiryDate || batch.expiry; unitCost = Number(batch.cost) || 0; }
      } catch { /* FEFO only when batches exist */ }
    }
    if (expiryDate && expiryDate.slice(0, 10) < localDateString()) {
      throw new Error(`الدفعة ${lotRef ?? ''} منتهية الصلاحية (${expiryDate.slice(0, 10)}) — لا يمكن صرفها.`);
    }
    const idempotencyKey = (options as any)?.idempotencyKey?.trim()
      || `${material.id}:${movementType}:${quantity}:${uuidv4().replace(/-/g, '').slice(0, 8)}`;
    return { warehouseId, locationId, lotRef, expiryDate, idempotencyKey, unitCost };
  }

  /** Append-only movement row: the document identity of every issued/returned quantity. */
  private insertMaterialMovement(db: { run: (sql: string, params?: unknown[]) => void }, input: {
    orderId: string; materialId: string; movementType: 'ISSUE' | 'RETURN' | 'DAMAGE' | 'LOSS' | 'BACKFLUSH';
    operationId: string | null; workCenterId: string | null; warehouseId: string; locationId: string | null;
    lotRef: string | null; serialRef: string | null; barcode: string | null; expiryDate: string | null;
    quantity: number; unitCost: number; idempotencyKey: string; notes: string | null; actorId: string;
  }): void {
    const duplicate = this.ctx.db.query<{ id: string }>(
      'SELECT id FROM production_material_movements WHERE idempotency_key = ?', [input.idempotencyKey],
    )[0];
    if (duplicate) throw new Error('تم تسجيل نفس سند الصرف مسبقًا (منع التكرار) — تحقق من المستند قبل إعادة الترصيد.');
    db.run(
      `INSERT INTO production_material_movements
        (id, order_id, material_id, movement_type, operation_id, work_center_id, warehouse_id, location_id,
         lot_ref, serial_ref, barcode, expiry_date, quantity, unit_cost, total_cost, idempotency_key, notes, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`pmm_${uuidv4().replace(/-/g, '').slice(0, 12)}`, input.orderId, input.materialId, input.movementType,
        input.operationId, input.workCenterId, input.warehouseId, input.locationId, input.lotRef, input.serialRef,
        input.barcode, input.expiryDate, input.quantity, input.unitCost,
        Math.round(input.quantity * input.unitCost * 100) / 100, input.idempotencyKey, input.notes, input.actorId,
        new Date().toISOString()],
    );
  }

  /** Material movements of one order (document trail: warehouse, lot, operation, actor…). */
  public getMaterialMovements(orderId: string): Array<Record<string, unknown>> {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.manage', 'manufacturing.orders.view']);
    const order = this.getProductionOrder(orderId);
    this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);
    return this.ctx.db.query<any>(
      `SELECT mm.id, mm.movement_type AS movementType, mm.warehouse_id AS warehouseId, mm.location_id AS locationId,
              mm.lot_ref AS lotRef, mm.serial_ref AS serialRef, mm.barcode, mm.expiry_date AS expiryDate,
              mm.quantity, mm.unit_cost AS unitCost, mm.total_cost AS totalCost, mm.notes,
              mm.operation_id AS operationId, mm.work_center_id AS workCenterId, wc.name AS workCenterName,
              p.name AS materialName, mm.actor_id AS actorId, mm.created_at AS createdAt
       FROM production_material_movements mm
       LEFT JOIN products p ON p.id = (SELECT product_id FROM production_order_materials WHERE id = mm.material_id)
       LEFT JOIN work_centers wc ON wc.id = mm.work_center_id
       WHERE mm.order_id = ? ORDER BY mm.created_at DESC LIMIT 500`,
      [orderId],
    );
  }

  /** Damaged / lost issued material (no stock return, cost stays on the order, documented). */
  public async recordMaterialLoss(materialId: string, quantity: number, kind: 'DAMAGE' | 'LOSS', notes?: string): Promise<ProductionOrderMaterial> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute']);
    if (kind !== 'DAMAGE' && kind !== 'LOSS') throw new Error('نوع الفقد غير صالح.');
    if (!notes?.trim()) throw new Error('توثيق سبب التلف أو الفقد مطلوب.');
    const material = this.ctx.db.query<ProductionOrderMaterial>('SELECT * FROM production_order_materials WHERE id = ?', [materialId])[0];
    if (!material) throw new Error('مادة أمر الإنتاج غير موجودة.');
    const order = this.getProductionOrder(material.orderId);
    const available = Math.round(((Number(material.consumedQty) || 0) - (Number(material.returnedQty) || 0)) * 1e6) / 1e6;
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > available + 1e-6) {
      throw new Error(`كمية التلف/الفقد يجب أن تكون بين صفر والصافي المصروف (${available}).`);
    }
    const lastIssue = this.ctx.db.query<{ lotRef: string | null; warehouseId: string | null; unitCost: number }>(
      `SELECT lot_ref AS lotRef, warehouse_id AS warehouseId, unit_cost AS unitCost
       FROM production_material_movements WHERE material_id = ? AND movement_type IN ('ISSUE','BACKFLUSH')
       ORDER BY created_at DESC LIMIT 1`, [materialId],
    )[0];
    await this.ctx.db.executeDurableTransaction(async (db) => {
      this.insertMaterialMovement(db, {
        orderId: order.id, materialId, movementType: kind,
        operationId: null, workCenterId: null,
        warehouseId: lastIssue?.warehouseId ?? order.warehouseId ?? '',
        locationId: null, lotRef: lastIssue?.lotRef ?? null, serialRef: null, barcode: null, expiryDate: null,
        quantity, unitCost: Number(lastIssue?.unitCost) || 0,
        idempotencyKey: `${materialId}:${kind}:${quantity}:${Date.now()}`,
        notes: notes.trim(), actorId: actor.id,
      });
      this.ctx.audit(kind === 'DAMAGE' ? 'تسجيل خامة تالفة' : 'تسجيل خامة فاقدة', materialId, {
        quantity, notes: notes.trim(), orderId: order.id,
      }, {
        entityType: 'PRODUCTION_ORDER_MATERIAL',
        siteId: order.siteId,
        reason: notes.trim() || undefined,
      });
    });
    return this.ctx.db.query<ProductionOrderMaterial>(
      `SELECT m.*, p.name AS product_name FROM production_order_materials m LEFT JOIN products p ON p.id = m.product_id WHERE m.id = ?`, [materialId],
    )[0];
  }

  /** Backflush: issues the remaining expected quantity of every material for the produced share. */
  public async backflushOrderMaterials(orderId: string): Promise<{ issued: number; skipped: number }> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute']);
    const order = this.getProductionOrder(orderId);
    this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);
    if (order.status !== 'IN_PROGRESS' && order.status !== 'RELEASED') throw new Error('Backflush متاح لأوامر الإصدار/التنفيذ فقط.');
    const ordered = Number(order.quantity) || 0;
    const producedShare = ordered > 0 ? Math.min(1, (Number(order.producedQty) || 0) / ordered) : 0;
    let issued = 0; let skipped = 0;
    for (const material of order.materials) {
      const net = (Number(material.consumedQty) || 0) - (Number(material.returnedQty) || 0);
      const target = Math.round((Number(material.plannedQty) || 0) * producedShare * 1e6) / 1e6;
      const remaining = Math.round((target - net) * 1e6) / 1e6;
      if (remaining <= 1e-6) { skipped += 1; continue; }
      try {
        await this.consumeMaterial(material.id, remaining, {
          backflush: true,
          notes: `Backflush تلقائي — نسبة الإنتاج ${Math.round(producedShare * 100)}%`,
          idempotencyKey: `${material.id}:BACKFLUSH:${orderId}:${producedShare}`,
        });
        issued += 1;
      } catch { skipped += 1; }
    }
    return { issued, skipped };
  }

  /**
   * Return issued-but-unused material from the production line back to the
   * warehouse. consumed_qty stays gross-issued so proportional auto-issuance
   * in completeOrder is unaffected; returned_qty tracks the unused share and
   * the credit transaction (PRODUCTION_MATERIAL_RETURN) reduces order cost.
   */
  public async returnMaterial(materialId: string, quantity: number, notes?: string, options?: ReturnMaterialOptions): Promise<ProductionOrderMaterial> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute']);
    const material = this.ctx.db.query<ProductionOrderMaterial>(
      `SELECT * FROM production_order_materials WHERE id = ?`,
      [materialId]
    )[0];
    if (!material) throw new Error('مادة أمر الإنتاج غير موجودة.');
    const order = this.getProductionOrder(material.orderId);
    // Completed orders released their reservations but leftover issued
    // material can still be returned; cancelled orders cannot.
    if (order.status === 'CANCELLED') throw new Error('لا يمكن إرجاع مواد لأمر إنتاج ملغى.');
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('كمية الإرجاع يجب أن تكون أكبر من صفر.');
    const netConsumed = Math.round(((Number(material.consumedQty) || 0) - (Number(material.returnedQty) || 0)) * 1e6) / 1e6;
    if (quantity - netConsumed > 1e-6) {
      throw new Error(`كمية الإرجاع تتجاوز الصافي المصروف من ${material.productName || material.productId}.`);
    }
    if (!order.warehouseId) throw new Error('أمر الإنتاج غير مرتبط بمخزن.');
    const returnQty = Math.round(quantity * 1e6) / 1e6;
    const now = new Date().toISOString();

    // Weighted-average issue cost of this material line for valuation.
    const avgCost = Number(this.ctx.db.query<{ unitCost: number }>(
      `SELECT COALESCE(SUM(quantity * unit_cost) / NULLIF(SUM(quantity), 0), 0) AS unitCost
       FROM material_issue_lots WHERE order_material_id = ?`,
      [materialId]
    )[0]?.unitCost || 0);
    const fallbackCost = Number(
      this.ctx.db.query<{ costPrice: number }>(`SELECT cost_price AS costPrice FROM products WHERE id = ?`, [material.productId])[0]?.costPrice || 0
    ) / 100;
    const unitCost = avgCost > 0 ? avgCost : fallbackCost;
    // Every returned quantity goes back to a real warehouse/location and a lot.
    const returnMovement = this.resolveMovementContext(material, order, options, 'RETURN', returnQty);
    const returnWarehouseId = returnMovement.warehouseId;

    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE warehouse_stock SET quantity_m2 = quantity_m2 + ?, last_updated = ? WHERE warehouse_id = ? AND product_id = ?`,
        [returnQty, now, returnWarehouseId, material.productId]
      );
      InventoryLocationStockService.receive(db, {
        warehouseId: returnWarehouseId,
        productId: material.productId,
        quantity: returnQty,
        actorId: actor.id,
        reason: 'مرتجع مواد إنتاج غير مصروفة',
      });
      const txId = `itx_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      const txNumber = db.nextNumber('INV');
      db.run(
        `INSERT INTO inventory_transactions (id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id, notes, performed_by, created_at)
         VALUES (?, ?, 'ADJUSTMENT_ADD', ?, ?, ?, 0, ROUND(?*100), ROUND(?*100), 'PRODUCTION_MATERIAL_RETURN', ?, ?, ?, ?)`,
        [txId, txNumber, material.productId, returnWarehouseId, returnQty,
         unitCost, returnQty * unitCost,
         order.id, notes?.trim() || 'مرتجع مواد من أمر إنتاج', actor.id, now]
      );
      new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', txId, 'CREATE');
      // Reverse the WIP capitalization for the returned quantity:
      // Dr 1104 (raw inventory) / Cr 1205 (work in process).
      const returnValue = returnQty * unitCost;
      if (returnValue > 0.004) {
        postLedgerEntry(db.getDatabase(), {
          date: localDateString(),
          description: `مرتجع مواد لأمر إنتاج ${order.orderNumber}: ${material.productName || material.productId}`,
          referenceType: 'PRODUCTION_MATERIAL_RETURN',
          referenceId: txId,
          createdBy: actor.id,
          branchId: order.branchId || null,
          accountMappingScope: this.getAccountMappingScope(order.id, material.productId),
          lines: [
            { accountCode: '1104', debit: returnValue, credit: 0 },
            { accountCode: '1205', debit: 0, credit: returnValue },
          ],
        });
      }
      if (InventoryCostingService.costingMethod(db) === 'FIFO' && unitCost > 0) {
        InventoryCostingService.addLayer(db, {
          productId: material.productId,
          warehouseId: returnWarehouseId,
          sourceTransactionId: txId,
          sourceType: 'PRODUCTION_MATERIAL_RETURN',
          sourceId: material.id,
          date: localDateString(),
          quantity: returnQty,
          unitCost,
        });
      }
      const newReturned = Math.round(((Number(material.returnedQty) || 0) + returnQty) * 1e6) / 1e6;
      const planned = Number(material.plannedQty) || 0;
      const status: ProductionMaterialStatus = netConsumed - returnQty >= planned - 1e-6 ? 'CONSUMED' : 'ISSUED';
      db.run(
        `UPDATE production_order_materials SET returned_qty = ?, status = ?, updated_at = ? WHERE id = ?`,
        [newReturned, status, now, materialId]
      );
      this.ctx.audit('مرتجع مواد إنتاج', materialId, { quantity: returnQty, orderId: order.id, notes: notes || null }, {
        entityType: 'PRODUCTION_ORDER_MATERIAL',
        siteId: order.siteId,
        before: { returnedQty: material.returnedQty, status: material.status },
        after: { returnedQty: newReturned, status },
        reason: notes?.trim() || undefined,
      });
      this.insertMaterialMovement(db, {
        orderId: order.id, materialId, movementType: 'RETURN',
        operationId: null, workCenterId: null, warehouseId: returnWarehouseId,
        locationId: returnMovement.locationId, lotRef: returnMovement.lotRef, serialRef: null, barcode: null,
        expiryDate: returnMovement.expiryDate, quantity: returnQty, unitCost,
        idempotencyKey: returnMovement.idempotencyKey, notes: notes?.trim() || null, actorId: actor.id,
      });
    });
    return this.ctx.db.query<ProductionOrderMaterial>(
      `SELECT m.*, p.name AS product_name
       FROM production_order_materials m
       LEFT JOIN products p ON p.id = m.product_id
       WHERE m.id = ?`,
      [materialId]
    )[0];
  }

  /**
   * Receive produced output for an order. When `outputQuantity` is omitted the
   * remaining order quantity is received (full completion, legacy behaviour).
   * A smaller quantity performs a partial receipt: materials are issued
   * proportionally to the cumulative produced share and the order stays
   * IN_PROGRESS until produced_qty reaches the ordered quantity.
   */
  public async completeOrder(id: string, outputQuantity?: number, details?: ProductionReceiptDetails): Promise<ProductionOrder> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAction(MFG_PERM.receive);
    const order = this.getProductionOrder(id);
    if (order.status !== 'IN_PROGRESS') throw new Error('لا يمكن إكمال أمر إنتاج إلا أثناء تنفيذه.');
    const orderedQty = Number(order.quantity) || 0;
    const alreadyProduced = Number((order as any).producedQty || 0);
    const remaining = Math.round((orderedQty - alreadyProduced) * 1e6) / 1e6;
    if (remaining <= 0) throw new Error('تم إنتاج الكمية المطلوبة بالكامل.');
    const batchQty = outputQuantity === undefined ? remaining : Number(outputQuantity);
    if (!Number.isFinite(batchQty) || batchQty <= 0) throw new Error('كمية الإنتاج يجب أن تكون أكبر من صفر.');
    const rejectedQty = Math.round((Number(details?.rejectedQuantity) || 0) * 1e6) / 1e6;
    const reworkQty = Math.round((Number(details?.reworkQuantity) || 0) * 1e6) / 1e6;
    if (rejectedQty < 0 || reworkQty < 0) throw new Error('كميات المرفوض وإعادة التشغيل يجب أن تكون غير سالبة.');
    // outputQuantity is the GOOD quantity received into stock; rejected and
    // reworked units came off the line too (they consumed materials) but never
    // become sellable stock — they are recorded as scrap / rework instead.
    const totalProduced = batchQty + rejectedQty + reworkQty;
    const overflow = Math.round((totalProduced - remaining) * 1e6) / 1e6;
    let overridden = false;
    if (overflow > 1e-6) {
      const overrideReason = details?.overrideReason?.trim() || '';
      if (!overrideReason || !PermissionService.can(actor, 'manufacturing.orders.approve')) {
        throw new Error('إجمالي الكمية المنتجة (سليمة + مرفوضة + إعادة تشغيل) تتجاوز الكمية المتبقية من الأمر — التجاوز يتطلب صلاحية اعتماد ومبررًا موثقًا.');
      }
      const maxOverflow = Math.max(1e-6, Math.round(orderedQty * 0.05 * 1e6) / 1e6);
      if (overflow > maxOverflow + 1e-6) {
        throw new Error(`تجاوز الكمية المسموح به 5% كحد أقصى (${maxOverflow})؛ المطلوب الزائد ${overflow}.`);
      }
      overridden = true;
    }
    const effectiveBatch = overridden ? batchQty : Math.min(batchQty, remaining);
    const newProduced = Math.round((alreadyProduced + totalProduced) * 1e6) / 1e6;
    const fullyProduced = newProduced >= orderedQty - 1e-6;
    // Workflow gate: the final receipt cannot close an order whose routing is still open.
    if (fullyProduced) {
      const open = (order.operations || []).filter((op) => op.status === 'PENDING' || op.status === 'IN_PROGRESS');
      if (open.length > 0) {
        throw new Error(`لا يمكن إكمال الأمر: توجد ${open.length} عملية تشغيل لم تُنجز أو تُتخطَّ بعد.`);
      }
    }
    const now = new Date().toISOString();
    let warehouseId = order.warehouseId;
    const requestedWarehouse = details?.warehouseId?.trim();
    if (requestedWarehouse) {
      const wh = this.ctx.db.query<{ branchId: string | null; isActive: number }>(
        'SELECT branch_id AS branchId, is_active AS isActive FROM warehouses WHERE id = ?', [requestedWarehouse],
      )[0];
      if (!wh) throw new Error('المخزن المحدد غير موجود.');
      if (!Number(wh.isActive)) throw new Error('المخزن المحدد غير نشط.');
      if (wh.branchId && order.branchId && wh.branchId !== order.branchId) throw new Error('المخزن المحدد لا يتبع فرع أمر الإنتاج.');
      warehouseId = requestedWarehouse;
    }
    if (!warehouseId) throw new Error('أمر الإنتاج غير مرتبط بمخزن.');
    const locationId = details?.locationId?.trim() || null;
    if (locationId) {
      const location = this.ctx.db.query<{ id: string }>(
        'SELECT id FROM warehouse_locations WHERE id = ? AND warehouse_id = ?', [locationId, warehouseId],
      )[0];
      if (!location) throw new Error('الموقع التخزيني المحدد لا يتبع المخزن.');
    }
    const receiptKey = details?.idempotencyKey?.trim() || null;
    if (receiptKey && this.ctx.db.query<{ key: string }>('SELECT receipt_key AS key FROM production_receipt_keys WHERE receipt_key = ?', [receiptKey])[0]) {
      throw new Error('تم تسجيل نفس عملية الاستلام مسبقًا (منع التكرار) — لا تُعد الإرسال.');
    }
    const serialNumbers = [...new Set((details?.serialNumbers ?? []).map((s) => s.trim()).filter(Boolean))];
    for (const serial of serialNumbers) {
      if (this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_serial_numbers WHERE serial_number = ?', [serial])[0]) {
        throw new Error(`الرقم التسلسلي «${serial}» مستخدم بالفعل.`);
      }
    }
    await this.ctx.db.executeDurableTransaction(async (db) => {
      // Issue materials proportionally to cumulative produced share:
      // target consumed = planned × (produced / ordered). Manual issuances
      // already deducted their share, so only the positive delta is issued.
      for (const material of order.materials) {
        // An approved over-receipt never over-issues materials beyond the BOM plan.
        const progressBase = Math.min(newProduced, orderedQty);
        const targetConsumed = orderedQty > 0
          ? Math.round(material.plannedQty * (progressBase / orderedQty) * 1e6) / 1e6
          : material.plannedQty;
        const issueQty = Math.round(Math.max(0, targetConsumed - material.consumedQty) * 1e6) / 1e6;
        if (issueQty <= 0) continue;
        this.issueMaterialStock(db, actor.id, order, material, issueQty, now, 'صرف مواد إنتاج');
        const newConsumed = Math.round((material.consumedQty + issueQty) * 1e6) / 1e6;
        db.run(
          `UPDATE production_order_materials SET consumed_qty = ?, status = ?, updated_at = ? WHERE id = ?`,
          [newConsumed, newConsumed >= material.plannedQty - 1e-6 ? 'CONSUMED' : 'ISSUED', now, material.id]
        );
      }

      // Receipt unit cost = cumulative actual material cost issued to the
      // order ÷ cumulative produced qty (frozen transaction costs, not the
      // current product price). Falls back to cost_price for legacy orders.
      const issuedCost = Number(db.query<{ cost: number }>(
        `SELECT COALESCE(SUM(total_cost), 0) / 100.0 AS cost
         FROM inventory_transactions
         WHERE reference_type = 'PRODUCTION_ORDER' AND reference_id = ? AND type = 'ADJUSTMENT_SUB'`,
        [id]
      )[0]?.cost || 0)
        - Number(db.query<{ cost: number }>(
          `SELECT COALESCE(SUM(total_cost), 0) / 100.0 AS cost
           FROM inventory_transactions
           WHERE reference_type = 'PRODUCTION_MATERIAL_RETURN' AND reference_id = ?`,
          [id]
        )[0]?.cost || 0);
      const fallbackUnitCost = Number(
        db.query<{ costPrice: number }>(`SELECT cost_price AS costPrice FROM products WHERE id = ?`, [order.productId])[0]?.costPrice || 0
      ) / 100;
      const receiptUnitCost = issuedCost > 0 && newProduced > 0
        ? Math.round((issuedCost / newProduced) * 10000) / 10000
        : fallbackUnitCost;

      // Lot/batch traceability: every production receipt is recorded as a
      // product batch linked back to the production order.
      const batchCount = db.query<{ count: number }>(
        `SELECT COUNT(*) AS count FROM product_batches WHERE production_order_id = ?`, [id]
      )[0];
      const batchNumber = `${order.orderNumber}-B${Number(batchCount?.count || 0) + 1}`;
      const batchId = `pb_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

      // Receive produced output into stock.
      db.run(
        `INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, last_updated)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity_m2 = quantity_m2 + ?, last_updated = ?`,
        [`ws_${uuidv4().replace(/-/g, '').slice(0, 12)}`, warehouseId, order.productId, effectiveBatch, now, effectiveBatch, now]
      );
      InventoryLocationStockService.receive(db, {
        warehouseId,
        productId: order.productId,
        quantity: effectiveBatch,
        actorId: actor.id,
        reason: 'استلام منتج مصنّع',
        ...(locationId ? { locationId } : {}),
      } as any);
      const finishedTxId = `itx_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      const finishedTxNumber = db.nextNumber('INV');
      db.run(
        `INSERT INTO inventory_transactions (id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id, notes, performed_by, created_at)
         VALUES (?, ?, 'ADJUSTMENT_ADD', ?, ?, ?, 0, ROUND(?*100), ROUND(?*100), 'PRODUCTION_ORDER', ?, ?, ?, ?)`,
        [finishedTxId, finishedTxNumber, order.productId, warehouseId, effectiveBatch,
         receiptUnitCost, effectiveBatch * receiptUnitCost,
         fullyProduced ? 'استلام منتج مصنّع' : 'استلام إنتاج جزئي', id, actor.id, now]
      );
      new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', finishedTxId, 'CREATE');
      // Automatic cost transfer: WIP (1205) converts to finished-goods
      // inventory (1104) at the cumulative actual issue cost per unit.
      const receiptValue = Math.round(effectiveBatch * receiptUnitCost * 100) / 100;
      if (receiptValue > 0.004) {
        postLedgerEntry(db.getDatabase(), {
          date: localDateString(),
          description: `استلام إنتاج ${order.orderNumber}: ${effectiveBatch} وحدة`,
          referenceType: 'PRODUCTION_RECEIPT',
          referenceId: finishedTxId,
          createdBy: actor.id,
          branchId: order.branchId || null,
          accountMappingScope: this.getAccountMappingScope(order.id, order.productId),
          lines: [
            { accountCode: '1104', debit: receiptValue, credit: 0 },
            { accountCode: '1205', debit: 0, credit: receiptValue },
          ],
        });
      }
      if (InventoryCostingService.costingMethod(db) === 'FIFO') {
        InventoryCostingService.addLayer(db, {
          productId: order.productId,
          warehouseId,
          sourceTransactionId: finishedTxId,
          sourceType: 'PRODUCTION_ORDER',
          sourceId: id,
          batchId,
          date: localDateString(),
          quantity: effectiveBatch,
          unitCost: receiptUnitCost,
        });
      }

      db.run(
        `INSERT INTO product_batches
          (id, product_id, warehouse_id, batch_number, tone_shade, caliber,
           production_date, received_date, quantity_m2, quantity_remaining_m2,
           production_order_id, created_by, created_at, quality_certificate_ref)
         VALUES (?, ?, ?, ?, '', '0', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          batchId, order.productId, warehouseId,
          batchNumber, now.slice(0, 10), now.slice(0, 10), effectiveBatch, effectiveBatch,
          id, actor.id, now, details?.certificateRef?.trim() || null,
        ]
      );
      // Link every not-yet-attributed material issue of this order to the
      // produced batch — issues are proportional to cumulative output, so
      // each receipt batch claims the issues recorded since the previous one.
      db.run(
        `UPDATE material_issue_lots SET produced_batch_id = ?
         WHERE production_order_id = ? AND produced_batch_id IS NULL`,
        [batchId, id]
      );

      // Serial master records for serialized products (one per finished unit).
      if (serialNumbers.length) {
        const scopeRow = db.query<any>(
          'SELECT branch_id AS branchId, site_id AS siteId, company_id AS companyId FROM production_orders WHERE id = ?', [id],
        )[0];
        for (const serial of serialNumbers) {
          db.run(
            `INSERT INTO manufacturing_serial_numbers
              (id, serial_number, product_id, production_order_id, status, branch_id, site_id, company_id, produced_at)
             VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`,
            [`serial_${uuidv4().replace(/-/g, '').slice(0, 12)}`, serial, order.productId, id,
              scopeRow?.branchId ?? null, scopeRow?.siteId ?? null, scopeRow?.companyId ?? null, now],
          );
        }
      }
      // Idempotency key claimed in the same transaction as the receipt.
      if (receiptKey) {
        db.run(
          `INSERT INTO production_receipt_keys (receipt_key, order_id, batch_id) VALUES (?, ?, ?)`,
          [receiptKey, id, batchId],
        );
      }
      // Genealogy: the finished batch is linked to every material (with lot),
      // completed operation and recorded serial that contributed to it.
      try {
        const materialMovements = db.query<any>(
          `SELECT material_id AS materialId, lot_ref AS lotRef, quantity,
                  operation_id AS operationId, work_center_id AS workCenterId
           FROM production_material_movements
           WHERE order_id = ? AND movement_type IN ('ISSUE', 'BACKFLUSH')`, [id],
        );
        const pushRow = (row: { sourceType: string; materialProductId?: string | null; lotRef?: string | null; quantity?: number | null; operationId?: string | null; workCenterId?: string | null; serialNumber?: string | null }) =>
          db.run(
            `INSERT INTO production_receipt_genealogy
              (id, product_batch_id, production_order_id, receipt_tx_id, source_type, material_product_id,
               lot_ref, quantity, operation_id, work_center_id, serial_number)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [`prg_${uuidv4().replace(/-/g, '').slice(0, 12)}`, batchId, id, finishedTxId, row.sourceType,
              row.materialProductId ?? null, row.lotRef ?? null, row.quantity ?? null,
              row.operationId ?? null, row.workCenterId ?? null, row.serialNumber ?? null],
          );
        for (const movement of materialMovements) {
          const productId = db.query<any>('SELECT product_id AS p FROM production_order_materials WHERE id = ?', [movement.materialId])[0]?.p ?? null;
          pushRow({ sourceType: 'MATERIAL', materialProductId: productId, lotRef: movement.lotRef, quantity: Number(movement.quantity) || 0, operationId: movement.operationId, workCenterId: movement.workCenterId });
        }
        for (const operation of db.query<any>(`SELECT id, work_center_id AS workCenterId FROM production_order_operations WHERE order_id = ? AND status = 'COMPLETED'`, [id])) {
          pushRow({ sourceType: 'OPERATION', operationId: operation.id, workCenterId: operation.workCenterId });
        }
        for (const serial of serialNumbers) pushRow({ sourceType: 'SERIAL', serialNumber: serial });
      } catch (genealogyError) {
        // Genealogy must never block the stock/ledger posting of a valid receipt.
        console.warn('[production] receipt genealogy skipped', genealogyError);
      }

      // QC gate: BOMs flagged requires_final_qc park the received quantity in
      // production_qc_holds — it leaves sellable stock and batch availability
      // until a FINAL quality disposition accepts it.
      const requiresQc = Number(
        db.query<{ requiresFinalQc: number }>(
          `SELECT requires_final_qc AS requiresFinalQc FROM bills_of_materials WHERE id = ?`, [order.bomId]
        )[0]?.requiresFinalQc || 0
      ) === 1;
      // Any open mandatory inspection also keeps the output out of sellable
      // stock, even when the BOM itself is not flagged requires_final_qc.
      const openMandatoryInspection = Number(
        db.query<{ n: number }>(
          `SELECT COUNT(*) AS n FROM manufacturing_quality_checks
           WHERE production_order_id = ? AND result = 'PENDING'`, [order.id]
        )[0]?.n || 0
      ) > 0;
      if (requiresQc || openMandatoryInspection) {
        this.holdOutputForQuality(db, actor.id, order, effectiveBatch, batchId, receiptUnitCost, now);
      }

      // Receipt-time rejection/rework: units that came off the line but are
      // not good output. They never enter stock — rejected units post a scrap
      // loss against WIP, reworked units spawn a linked rework order. Both are
      // logged as FINAL failed quality checks so they surface in the scrap &
      // rework registry with their cost.
      const receiptNotes = details?.notes?.trim() || null;
      const recordRejectedPortion = async (qty: number, disposition: 'SCRAP' | 'REWORK'): Promise<void> => {
        if (qty <= 0) return;
        const checkId = `mqc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO manufacturing_quality_checks
            (id, production_order_id, inspection_type, result, quantity_inspected, quantity_accepted, quantity_rejected,
             notes, inspector_id, branch_id, disposition, disposition_qty, disposition_at, created_at, updated_at)
           VALUES (?, ?, 'FINAL', 'FAIL', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [checkId, id, qty, qty, receiptNotes, actor.id, order.branchId, disposition, qty, now, now, now]
        );
        if (disposition === 'SCRAP') {
          const scrapValue = Math.round(qty * receiptUnitCost * 100) / 100;
          if (scrapValue > 0.004) {
            postLedgerEntry(db.getDatabase(), {
              date: localDateString(),
              description: `هالك استلام إنتاج ${order.orderNumber}: ${qty} وحدة`,
              referenceType: 'QUALITY_SCRAP',
              referenceId: checkId,
              createdBy: actor.id,
              branchId: order.branchId || null,
              accountMappingScope: this.getAccountMappingScope(order.id, order.productId),
              lines: [
                { accountCode: '5201', debit: scrapValue, credit: 0 },
                { accountCode: '1205', debit: 0, credit: scrapValue },
              ],
            });
          }
        } else {
          await this.insertReworkOrder(actor, order.id, qty, { qualityCheckId: checkId, notes: receiptNotes || undefined });
        }
      };
      await recordRejectedPortion(rejectedQty, 'SCRAP');
      await recordRejectedPortion(reworkQty, 'REWORK');

      db.run(
        `UPDATE production_orders SET produced_qty = ?, updated_at = ? WHERE id = ?`,
        [newProduced, now, id]
      );

      if (fullyProduced) {
        // Any leftover reservation (reserved but never issued) goes back to
        // the available pool now that the order is fully consumed.
        this.releaseMaterialReservations(db, order, now);
        db.run(
          `UPDATE production_order_materials SET consumed_qty = planned_qty, status = 'CONSUMED', updated_at = ? WHERE order_id = ?`,
          [now, id]
        );
        db.run(
          `UPDATE production_order_operations SET status = 'COMPLETED', completed_at = COALESCE(completed_at, ?), actual_minutes = COALESCE(NULLIF(actual_minutes,0), planned_minutes), updated_at = ? WHERE order_id = ? AND status != 'SKIPPED'`,
          [now, now, id]
        );
        db.run(
          `UPDATE production_orders SET status = 'COMPLETED', completed_at = ?, updated_at = ? WHERE id = ?`,
          [now, now, id]
        );
        this.postCompletionCostToLedger(db, actor.id, order);
        this.ctx.audit('إكمال أمر إنتاج', id, { quantity: orderedQty, producedQty: newProduced, receivedQty: effectiveBatch, rejectedQty, reworkQty, warehouseId, overridden, overrideReason: overridden ? details?.overrideReason?.trim() ?? null : null }, {
          entityType: 'PRODUCTION_ORDER',
          siteId: order.siteId,
          before: { status: order.status, producedQty: order.producedQty },
          after: { status: 'COMPLETED', producedQty: newProduced },
        });
      } else {
        this.ctx.audit('استلام إنتاج جزئي', id, { batchQty: effectiveBatch, producedQty: newProduced, rejectedQty, reworkQty, orderedQty, warehouseId, overridden, overrideReason: overridden ? details?.overrideReason?.trim() ?? null : null }, {
          entityType: 'PRODUCTION_ORDER',
          siteId: order.siteId,
          before: { status: order.status, producedQty: order.producedQty },
          after: { status: order.status, producedQty: newProduced },
        });
      }
    });
    const completedOrder = this.getProductionOrder(id);
    if (completedOrder.salesOrderId) this.syncLinkedSalesOrderStatus(completedOrder.salesOrderId);
    return completedOrder;
  }

  /**
   * Move just-received output out of sellable stock into a QC hold. The
   * warehouse balance, bin allocation, batch availability and FIFO layer all
   * reflect that the quantity is pending final inspection; a quality
   * ACCEPT disposition releases it back through QualityModule.
   * Must run inside a financial transaction.
   */
  private holdOutputForQuality(
    db: any, actorId: string, order: ProductionOrder,
    quantity: number, batchId: string, unitCost: number, now: string
  ): void {
    const warehouseId = order.warehouseId!;
    const fifoEnabled = InventoryCostingService.costingMethod(db) === 'FIFO';
    db.run(
      `UPDATE warehouse_stock SET quantity_m2 = quantity_m2 - ?, last_updated = ? WHERE warehouse_id = ? AND product_id = ?`,
      [quantity, now, warehouseId, order.productId]
    );
    InventoryLocationStockService.release(db, {
      warehouseId,
      productId: order.productId,
      quantity,
      actorId,
      reason: 'حجر جودة بانتظار الفحص النهائي',
    });
    db.run(
      `UPDATE product_batches SET quantity_remaining_m2 = MAX(0, quantity_remaining_m2 - ?) WHERE id = ?`,
      [quantity, batchId]
    );
    if (fifoEnabled) {
      const holdTxId = `itx_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      db.run(
        `INSERT INTO inventory_transactions (id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id, notes, performed_by, created_at)
         VALUES (?, ?, 'ADJUSTMENT_SUB', ?, ?, ?, 0, ROUND(?*100), ROUND(?*100), 'PRODUCTION_QC_HOLD', ?, 'حجر جودة بانتظار الفحص النهائي', ?, ?)`,
        [holdTxId, db.nextNumber('INV'), order.productId, warehouseId, quantity,
         unitCost, quantity * unitCost, order.id, actorId, now]
      );
      new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', holdTxId, 'CREATE');
      // Consume the cost layers of THIS production batch only — a generic
      // planFifo would eat the oldest layers of unrelated stock while the
      // physical units held belong to this receipt.
      const layers = db.query(
        `SELECT id, quantity_remaining AS qty, unit_cost / 100.0 AS unitCost
         FROM inventory_cost_layers
         WHERE product_id = ? AND warehouse_id = ? AND batch_id = ? AND quantity_remaining > 0.009
         ORDER BY received_at, created_at, rowid`,
        [order.productId, warehouseId, batchId]
      );
      let needed = quantity;
      const allocations: Array<{ layerId: string; quantity: number; unitCost: number }> = [];
      for (const layer of layers) {
        if (needed <= 0.009) break;
        const take = Math.min(Number(layer.qty), needed);
        if (take <= 0) continue;
        allocations.push({ layerId: layer.id, quantity: take, unitCost: Number(layer.unitCost) });
        needed = Math.round((needed - take) * 1e6) / 1e6;
      }
      if (needed > 0.009) {
        // Batch layers short (e.g. rows created before batch tagging): fall
        // back to the oldest remaining layers of the product. planFifo is
        // deliberately not used here — it reconciles layers against
        // warehouse_stock, which this hold has just decremented.
        const rest = db.query(
          `SELECT id, quantity_remaining AS qty, unit_cost / 100.0 AS unitCost
           FROM inventory_cost_layers
           WHERE product_id = ? AND warehouse_id = ? AND quantity_remaining > 0.009
           ORDER BY received_at, created_at, rowid`,
          [order.productId, warehouseId]
        );
        for (const layer of rest) {
          if (needed <= 0.009) break;
          const take = Math.min(Number(layer.qty), needed);
          if (take <= 0) continue;
          allocations.push({ layerId: layer.id, quantity: take, unitCost: Number(layer.unitCost) });
          needed = Math.round((needed - take) * 1e6) / 1e6;
        }
      }
      if (allocations.length > 0) {
        const planTotal = allocations.reduce((s, a) => s + a.quantity * a.unitCost, 0);
        InventoryCostingService.consumeFifo(db, holdTxId, {
          quantity,
          totalCost: Math.round(planTotal * 100) / 100,
          unitCost: quantity > 0 ? Math.round((planTotal / quantity) * 100) / 100 : 0,
          allocations,
        });
      }
    }
    db.run(
      `INSERT INTO production_qc_holds
        (id, production_order_id, product_batch_id, warehouse_id, product_id,
         quantity_m2, unit_cost, total_cost, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'HELD', ?, ?)`,
      [
        `hld_${uuidv4().replace(/-/g, '').slice(0, 12)}`, order.id, batchId, warehouseId, order.productId,
        quantity, Math.round(unitCost * 100), Math.round(quantity * unitCost * 100), actorId, now,
      ]
    );
  }

  /** QC-held quantities per order (HELD only) for inspection screens. */
  /**
   * Reverse a production receipt (correction/cancellation with a reverse
   * voucher): only for an untouched batch (nothing consumed, no QC hold),
   * posts a mirror inventory transaction and reverses the WIP→FG ledger entry,
   * rolls the order progress back, and keeps the receipt key so the same
   * voucher can never post twice.
   */
  public async reverseProductionReceipt(batchId: string, reason: string): Promise<ProductionOrder> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAction(MFG_PERM.approve);
    const why = reason?.trim();
    if (!why) throw new Error('سبب العكس مطلوب.');
    const batch = this.ctx.db.query<any>('SELECT * FROM product_batches WHERE id = ?', [batchId])[0];
    if (!batch) throw new Error('دفعة الإنتاج غير موجودة.');
    const orderId = batch.production_order_id;
    if (!orderId) throw new Error('الدفعة غير مرتبطة بأمر إنتاج.');
    const order = this.getProductionOrder(orderId);
    if (order.branchId) this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);
    const qty = Math.round((Number(batch.quantity_m2) || 0) * 1e6) / 1e6;
    const remaining = Math.round((Number(batch.quantity_remaining_m2 ?? qty)) * 1e6) / 1e6;
    if (qty <= 0) throw new Error('الدفعة عُكست مسبقًا أو كميتها صفر.');
    if (remaining < qty - 1e-6) throw new Error('لا يمكن عكس دفعة استُهلك جزء منها من المخزون.');
    const warehouseId = batch.warehouse_id;
    if (!warehouseId) throw new Error('الدفعة غير مرتبطة بمخزن.');
    const held = Number(this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM production_qc_holds WHERE production_order_id = ? AND status = 'HELD'`, [orderId])[0]?.n);
    if (held > 0) throw new Error('حرّر حجز الجودة قبل عكس الاستلام.');
    const stock = Number(this.ctx.db.query<any>(
      'SELECT quantity_m2 FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?', [warehouseId, batch.product_id])[0]?.quantity_m2 || 0);
    if (stock < qty - 1e-6) throw new Error('رصيد المخزن أقل من كمية الدفعة — عدّل المخزون أولًا.');
    const receiptTxId = this.ctx.db.query<any>(
      'SELECT receipt_tx_id AS txId FROM production_receipt_genealogy WHERE product_batch_id = ? AND receipt_tx_id IS NOT NULL LIMIT 1', [batchId],
    )[0]?.txId ?? null;
    const receiptTx = receiptTxId
      ? this.ctx.db.query<any>('SELECT * FROM inventory_transactions WHERE id = ?', [receiptTxId])[0]
      : null;
    const unitCost = Number(receiptTx?.unit_cost ?? 0) / 100;
    const layer = receiptTxId
      ? this.ctx.db.query<any>(
        'SELECT id, quantity_received AS quantityReceived, quantity_remaining AS quantityRemaining FROM inventory_cost_layers WHERE source_transaction_id = ?', [receiptTxId],
      )[0]
      : null;
    if (layer && Number(layer.quantityRemaining) < Number(layer.quantityReceived) - 1e-6) {
      throw new Error('لا يمكن عكس استلام استُهلك جزء من طبقته في FIFO — استخدم تسوية مخزنية.');
    }
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run('UPDATE warehouse_stock SET quantity_m2 = quantity_m2 - ?, last_updated = ? WHERE warehouse_id = ? AND product_id = ?',
        [qty, now, warehouseId, batch.product_id]);
      InventoryLocationStockService.release(db, {
        warehouseId, productId: batch.product_id, quantity: qty, actorId: actor.id, reason: 'عكس استلام إنتاج',
      });
      const txId = `itx_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      const txNumber = db.nextNumber('INV');
      db.run(
        `INSERT INTO inventory_transactions (id, transaction_number, type, product_id, warehouse_id, quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id, notes, performed_by, created_at)
         VALUES (?, ?, 'ADJUSTMENT_SUB', ?, ?, ?, 0, ROUND(?*100), ROUND(?*100), 'PRODUCTION_RECEIPT_REVERSAL', ?, ?, ?, ?)`,
        [txId, txNumber, batch.product_id, warehouseId, qty, unitCost, qty * unitCost, orderId, why, actor.id, now],
      );
      new BusinessRecordSyncService(db).capture(db, 'inventory_transaction', txId, 'CREATE');
      const value = Math.round(qty * unitCost * 100) / 100;
      if (value > 0.004) {
        postLedgerEntry(db.getDatabase(), {
          date: localDateString(),
          description: `عكس استلام إنتاج ${order.orderNumber}: ${qty} وحدة`,
          referenceType: 'PRODUCTION_RECEIPT_REVERSAL',
          referenceId: txId,
          createdBy: actor.id,
          branchId: order.branchId || null,
          accountMappingScope: this.getAccountMappingScope(order.id, order.productId),
          lines: [
            { accountCode: '1104', debit: 0, credit: value },
            { accountCode: '1205', debit: value, credit: 0 },
          ],
        });
      }
      if (layer) db.run('DELETE FROM inventory_cost_layers WHERE id = ?', [layer.id]);
      db.run('UPDATE product_batches SET quantity_m2 = 0, quantity_remaining_m2 = 0 WHERE id = ?', [batchId]);
      const produced = Math.max(0, Math.round((Number(order.producedQty) - qty) * 1e6) / 1e6);
      if (produced >= Number(order.quantity) - 1e-6) {
        db.run('UPDATE production_orders SET produced_qty = ?, updated_at = ? WHERE id = ?', [produced, now, orderId]);
      } else {
        db.run(`UPDATE production_orders SET produced_qty = ?, status = 'IN_PROGRESS', completed_at = NULL, updated_at = ? WHERE id = ?`, [produced, now, orderId]);
      }
      this.ctx.audit('عكس استلام إنتاج', batchId, { orderId, qty, reason: why, unitCost, reversalTxId: txId }, {
        entityType: 'PRODUCTION_RECEIPT',
        siteId: order.siteId,
        before: { producedQty: order.producedQty },
        after: { producedQty: produced },
        reason: why,
      });
    });
    return this.getProductionOrder(orderId);
  }

  public getQcHeldQuantity(orderId: string): number {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view', 'manufacturing.orders.view']);
    const row = this.ctx.db.query<{ qty: number }>(
      `SELECT COALESCE(SUM(quantity_m2), 0) AS qty FROM production_qc_holds WHERE production_order_id = ? AND status = 'HELD'`,
      [orderId]
    )[0];
    return Number(row?.qty || 0);
  }

  /**
   * Create a PLANNED rework order for `quantity` units rejected from
   * `sourceOrderId`. Copies product/BOM/branch/warehouse/priority, scales the
   * source routing minutes to the rework quantity, and links back through
   * rework_of_order_id + source_quality_check_id. The source order is NOT
   * reopened — this order is the production vehicle for the rejected output,
   * and its own receipt passes through the same QC gate when the BOM
   * requires final inspection. Safe to call inside a financial transaction.
   */
  public async createReworkOrder(
    sourceOrderId: string,
    quantity: number,
    options?: { qualityCheckId?: string; notes?: string }
  ): Promise<ProductionOrder> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create', 'manufacturing.quality.manage', 'manufacturing.disposition.manage']);
    return this.insertReworkOrder(actor, sourceOrderId, quantity, options);
  }

  /**
   * Inserts a rework order without re-checking permissions — callers either
   * went through createReworkOrder's gate or already hold the completing
   * order's execute permission inside completeOrder's transaction.
   */
  private async insertReworkOrder(
    actor: { id: string; fullName?: string },
    sourceOrderId: string,
    quantity: number,
    options?: { qualityCheckId?: string; notes?: string }
  ): Promise<ProductionOrder> {
    const source = this.getOrderInternal(sourceOrderId);
    if (!source) throw new Error('أمر الإنتاج الأصلي غير موجود.');
    if (source.status === 'CANCELLED') throw new Error('لا يمكن إنشاء إعادة عمل لأمر إنتاج ملغى.');
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error('كمية إعادة العمل يجب أن تكون أكبر من صفر.');
    }
    const bom = this.ctx.db.query<{ id: string }>(
      `SELECT id FROM bills_of_materials WHERE id = ?`, [source.bomId]
    )[0];
    if (!bom) throw new Error('قائمة مواد أمر الإنتاج الأصلي غير موجودة.');

    const sourceQty = Number(source.quantity) || 0;
    const scale = sourceQty > 0 ? quantity / sourceQty : 1;
    const requirements = this.boms.getBomLeafRequirements(source.bomId, quantity);
    const opRows = source.operations.length > 0
      ? source.operations.map((op) => ({
          workCenterId: op.workCenterId,
          plannedMinutes: Math.round((Number(op.plannedMinutes) || 0) * scale * 100) / 100,
          operationName: op.operationName || null,
          qcPoints: op.qcPoints || null,
          bomOperationId: op.bomOperationId || null,
        }))
      : this.boms.loadBomOperations(source.bomId).map((op) => ({
          workCenterId: op.workCenterId,
          plannedMinutes: Math.round((Number(op.minutesPerUnit) || 0) * quantity * 100) / 100,
          operationName: op.operationName || null,
          qcPoints: op.qcPoints || null,
          bomOperationId: op.id || null,
        }));

    const id = `po_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const orderNumber = this.ctx.db.nextNumber('PO');
    const now = new Date().toISOString();
    const notes = [
      `إعادة عمل للأمر ${source.orderNumber}`,
      options?.notes?.trim() || null,
    ].filter(Boolean).join(' — ') || null;
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO production_orders
          (id, order_number, product_id, bom_id, quantity, status, priority, start_date, due_date,
           branch_id, warehouse_id, company_id, site_id, project_id, sales_order_id, order_item_id, customer_id, notes,
           approval_status, rework_of_order_id, source_quality_check_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'PLANNED', ?, NULL, NULL, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, 'NONE', ?, ?, ?, ?, ?)`,
        [
          id, orderNumber, source.productId, source.bomId, quantity, source.priority,
          source.branchId, source.warehouseId, source.companyId ?? null, source.siteId ?? null, source.projectId ?? null,
          source.customerId, notes,
          source.id, options?.qualityCheckId || null, actor.id, now, now,
        ]
      );
      for (const requirement of requirements) {
        db.run(
          `INSERT INTO production_order_materials (id, order_id, product_id, planned_qty, consumed_qty, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 0, 'PENDING', ?, ?)`,
          [
            `pom_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, requirement.componentProductId,
            requirement.quantity, now, now,
          ]
        );
      }
      opRows.forEach((operation, index) => {
        const workCenter = db.query<{ id: string }>(
          `SELECT id FROM work_centers WHERE id = ?`, [operation.workCenterId]
        )[0];
        if (!workCenter) throw new Error('مركز العمل المحدد في التوجيه الأصلي غير موجود.');
        db.run(
          `INSERT INTO production_order_operations (id, order_id, work_center_id, sequence, planned_minutes, actual_minutes, status, operation_name, qc_points, bom_operation_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, 'PENDING', ?, ?, ?, ?, ?)`,
          [
            `pop_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, operation.workCenterId,
            index, operation.plannedMinutes || 0,
            operation.operationName || null, operation.qcPoints || null, operation.bomOperationId || null,
            now, now,
          ]
        );
      });
      this.ctx.audit('إنشاء أمر إعادة عمل', id, { sourceOrderId: source.id, quantity, qualityCheckId: options?.qualityCheckId || null }, {
        entityType: 'PRODUCTION_ORDER',
        siteId: source.siteId,
        after: { sourceOrderId: source.id, quantity, status: 'PLANNED' },
      });
    });
    return this.getProductionOrder(id);
  }

  /** Rework orders spawned from a given production order. */
  public getReworkOrders(sourceOrderId: string): ProductionOrder[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.orders.create', 'manufacturing.quality.view']);
    const source = this.getOrderInternal(sourceOrderId);
    if (!source) throw new Error('أمر الإنتاج غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(source.branchId, actor);
    const orders = this.ctx.db.query<ProductionOrder>(
      `SELECT po.*, p.name AS product_name, b.name AS bom_name, br.name AS branch_name, w.name AS warehouseName, po.warehouse_id AS warehouseId
       FROM production_orders po
       JOIN products p ON p.id = po.product_id
       JOIN bills_of_materials b ON b.id = po.bom_id
       LEFT JOIN branches br ON br.id = po.branch_id
       LEFT JOIN warehouses w ON w.id = po.warehouse_id
       WHERE po.rework_of_order_id = ?
       ORDER BY po.created_at`,
      [sourceOrderId]
    );
    return orders.map((order) => {
      order.materials = this.loadOrderMaterials(order.id);
      order.operations = this.loadOrderOperations(order.id);
      return order;
    });
  }

  public getWipValuation(siteId?: string): { orders: WipOrder[]; totalMaterialCost: number; totalQuantity: number } {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'o');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const rows = this.ctx.db.query<any>(
      `SELECT o.id, o.order_number AS orderNumber, o.product_id AS productId, p.name AS productName,
              o.quantity, o.status, o.branch_id AS branchId, p.cost_price / 100.0 AS finishedProductCostPrice
       FROM production_orders o
       JOIN products p ON p.id = o.product_id
       WHERE o.status IN ('RELEASED', 'IN_PROGRESS') AND ${scope.clause}${siteClause}
       ORDER BY o.created_at DESC`,
      [...scope.params, ...(site?.params ?? [])]
    );
    const orders: WipOrder[] = rows.map((row) => {
      const materials = this.ctx.db.query<any>(
        `SELECT m.planned_qty AS plannedQty, pr.cost_price / 100.0 AS costPrice
         FROM production_order_materials m
         JOIN products pr ON pr.id = m.product_id
         WHERE m.order_id = ?`,
        [row.id]
      );
      const materialCost = materials.reduce((sum, m) => sum + (Number(m.plannedQty) || 0) * (Number(m.costPrice) || 0), 0);
      return {
        orderId: row.id,
        orderNumber: row.orderNumber,
        productName: row.productName,
        quantity: Number(row.quantity) || 0,
        status: row.status,
        branchId: row.branchId,
        materialCost: Math.round(materialCost * 100) / 100,
        finishedProductCostPrice: Number(row.finishedProductCostPrice) || 0,
      };
    });
    const totalMaterialCost = Math.round(orders.reduce((s, o) => s + o.materialCost, 0) * 100) / 100;
    const totalQuantity = orders.reduce((s, o) => s + o.quantity, 0);
    return { orders, totalMaterialCost, totalQuantity };
  }

  public async cancelOrder(id: string, reason?: string): Promise<ProductionOrder> {
    this.ctx.guardWrites();
    this.ctx.requireAction(MFG_PERM.update);
    const order = this.getProductionOrder(id);
    if (order.status === 'COMPLETED' || order.status === 'CANCELLED') {
      throw new Error('لا يمكن إلغاء أمر إنتاج مكتمل أو ملغى بالفعل.');
    }
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      this.releaseMaterialReservations(db, order, now);
      db.run(
        `UPDATE production_orders SET status = 'CANCELLED', updated_at = ? WHERE id = ?`,
        [now, id]
      );
    });
    this.ctx.audit('إلغاء أمر إنتاج', id, { reason: reason || null }, {
      entityType: 'PRODUCTION_ORDER',
      siteId: order.siteId,
      before: { status: order.status },
      after: { status: 'CANCELLED' },
      reason: (reason || '').trim() || 'إلغاء أمر إنتاج',
    });
    const cancelledOrder = this.getProductionOrder(id);
    if (cancelledOrder.salesOrderId) this.syncLinkedSalesOrderStatus(cancelledOrder.salesOrderId);
    return cancelledOrder;
  }

  /**
   * Production coverage progress for a sales order: only items whose product
   * has a BOM (i.e. manufactured items) are counted; stock items are ignored.
   */
  public getSalesOrderProductionProgress(salesOrderId: string): {
    salesOrderId: string;
    totalItems: number;
    producedItems: number;
    inProductionItems: number;
    pendingItems: number;
    allCompleted: boolean;
    coveragePercent: number;
  } {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view']);
    const order = this.ctx.db.query<{ branchId: string | null }>(
      `SELECT branch_id AS branchId FROM orders WHERE id = ?`, [salesOrderId]
    )[0];
    if (!order) throw new Error('أمر البيع غير موجود.');
    if (order.branchId) this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);
    return this.computeSalesOrderProductionProgress(salesOrderId);
  }

  private computeSalesOrderProductionProgress(salesOrderId: string): {
    salesOrderId: string;
    totalItems: number;
    producedItems: number;
    inProductionItems: number;
    pendingItems: number;
    allCompleted: boolean;
    coveragePercent: number;
  } {
    const items = this.ctx.db.query<{ orderItemId: string; statuses: string | null }>(
      `SELECT oi.id AS orderItemId,
              (SELECT GROUP_CONCAT(po.status, ',') FROM production_orders po
                WHERE po.order_item_id = oi.id AND po.status != 'CANCELLED') AS statuses
       FROM order_items oi
       WHERE oi.order_id = ?
         AND (
           EXISTS (SELECT 1 FROM bills_of_materials b WHERE b.product_id = oi.product_id)
           OR EXISTS (SELECT 1 FROM production_orders po2 WHERE po2.order_item_id = oi.id AND po2.status != 'CANCELLED')
         )`,
      [salesOrderId]
    );
    const ACTIVE = new Set(['PLANNED', 'RELEASED', 'IN_PROGRESS']);
    let producedItems = 0;
    let inProductionItems = 0;
    let pendingItems = 0;
    for (const item of items) {
      const statuses = (item.statuses || '').split(',').filter(Boolean);
      const hasActive = statuses.some((status) => ACTIVE.has(status));
      const hasCompleted = statuses.includes('COMPLETED');
      if (hasCompleted && !hasActive) producedItems += 1;
      else if (hasActive || hasCompleted) inProductionItems += 1;
      else pendingItems += 1;
    }
    const totalItems = items.length;
    const done = producedItems + inProductionItems;
    return {
      salesOrderId,
      totalItems,
      producedItems,
      inProductionItems,
      pendingItems,
      allCompleted: totalItems > 0 && producedItems === totalItems,
      coveragePercent: totalItems > 0 ? Math.round((done / totalItems) * 100) : 0,
    };
  }

  /**
   * Reflect manufacturing progress onto the linked sales order status:
   *  - all manufactured items produced → READY (جاهز)
   *  - some progress                  → PROCESSING (قيد التجهيز)
   *  - production fully cancelled     → back to CONFIRMED
   * Only forward transitions are applied; COMPLETED/CANCELLED orders are untouched.
   */
  /** Public wrapper used by quality dispositions (e.g. REWORK reopens orders). */
  public syncSalesOrderStatus(salesOrderId: string): void {
    this.syncLinkedSalesOrderStatus(salesOrderId);
  }

  private syncLinkedSalesOrderStatus(salesOrderId: string): void {
    const progress = this.computeSalesOrderProductionProgress(salesOrderId);
    const order = this.ctx.db.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = ?`, [salesOrderId]
    )[0];
    // COMPLETED/CANCELLED are terminal; READY already implies produced output.
    if (!order || ['COMPLETED', 'CANCELLED', 'READY'].includes(order.status)) return;
    let next: string | null = null;
    if (progress.totalItems > 0 && progress.allCompleted) {
      next = 'READY';
    } else if (progress.producedItems + progress.inProductionItems > 0) {
      if (['PENDING', 'CONFIRMED', 'PARTIAL'].includes(order.status)) next = 'PROCESSING';
    } else if (order.status === 'PROCESSING') {
      next = 'CONFIRMED';
    }
    if (next && next !== order.status) {
      this.ctx.db.run(
        `UPDATE orders SET status = ?, updated_at = ? WHERE id = ?`,
        [next, new Date().toISOString(), salesOrderId]
      );
      new BusinessRecordSyncService(this.ctx.db).capture(this.ctx.db, 'sales_order', salesOrderId, 'UPDATE');
      this.ctx.audit('تحديث حالة أمر البيع من الإنتاج', salesOrderId, { status: next, coveragePercent: progress.coveragePercent });
    }
  }

  /**
   * Sales order items whose product has an ACTIVE BOM and are not yet covered
   * by a non-cancelled production order (make-to-order candidates).
   */
  public getSalesOrderProductionCandidates(siteId?: string): SalesOrderProductionCandidate[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.orders.create']);
    const scope = this.ctx.branchAccess.sqlScope('so.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'so', false);
    const siteClause = site ? ` AND ${site.clause}` : '';
    const siteParams = site?.params ?? [];
    return this.ctx.db.query<SalesOrderProductionCandidate>(
      `SELECT oi.id AS orderItemId, oi.order_id AS salesOrderId, so.order_number AS salesOrderNumber,
              so.customer_id AS customerId, c.name AS customerName,
              oi.product_id AS productId, oi.product_name AS productName, oi.quantity_m2 AS quantity,
              p.sell_unit AS unit,
              bom.bomId, bom.bomName
       FROM order_items oi
       JOIN orders so ON so.id = oi.order_id
       LEFT JOIN customers c ON c.id = so.customer_id
       JOIN products p ON p.id = oi.product_id
       JOIN (
         SELECT b.product_id, b.id AS bomId, b.name AS bomName
         FROM bills_of_materials b
         WHERE b.status = 'ACTIVE'
           AND b.id = (
             SELECT b2.id FROM bills_of_materials b2
             WHERE b2.product_id = b.product_id AND b2.status = 'ACTIVE'
             ORDER BY b2.updated_at DESC, b2.created_at DESC
             LIMIT 1
           )
       ) bom ON bom.product_id = oi.product_id
       LEFT JOIN production_orders po ON po.order_item_id = oi.id AND po.status != 'CANCELLED'
       WHERE po.id IS NULL
         AND so.status NOT IN ('CANCELLED', 'COMPLETED')
         AND ${scope.clause}${siteClause}
       ORDER BY so.date DESC, oi.id`,
      [...scope.params, ...siteParams]
    );
  }

  /**
   * Make-to-order overview: every sales item (converted or not) with ordered,
   * converted, produced and delivered quantities so partial conversions stay
   * visible and are never duplicated.
   */
  public getSalesOrderProductionOverview(siteId?: string): SalesOrderProductionOverviewRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.orders.create']);
    const scope = this.ctx.branchAccess.sqlScope('so.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'so', false);
    const siteClause = site ? ` AND ${site.clause}` : '';
    const rows = this.ctx.db.query<any>(
      `SELECT oi.id AS orderItemId, oi.order_id AS salesOrderId, so.order_number AS salesOrderNumber,
              so.customer_id AS customerId, c.name AS customerName,
              oi.product_id AS productId, oi.product_name AS productName, p.sell_unit AS unit,
              oi.quantity_m2 AS orderedQty, COALESCE(oi.delivered_m2, 0) AS deliveredQty,
              so.status AS salesStatus, so.expected_delivery_date AS deliveryDate, so.warehouse_id AS warehouseId,
              bom.bomId, bom.bomName, mr.id AS routeId, mr.code AS routeCode, mr.version AS routeVersion,
              COALESCE((SELECT SUM(po.quantity) FROM production_orders po
                        WHERE po.order_item_id = oi.id AND po.status != 'CANCELLED'), 0) AS convertedQty,
              COALESCE((SELECT SUM(po.produced_qty) FROM production_orders po
                        WHERE po.order_item_id = oi.id AND po.status != 'CANCELLED'), 0) AS producedQty,
              (SELECT COUNT(*) FROM production_orders po
               WHERE po.order_item_id = oi.id AND po.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')) AS activeOrders,
              (SELECT GROUP_CONCAT(po.order_number, ',') FROM production_orders po
               WHERE po.order_item_id = oi.id AND po.status != 'CANCELLED') AS productionOrderNumbers
       FROM order_items oi
       JOIN orders so ON so.id = oi.order_id
       LEFT JOIN customers c ON c.id = so.customer_id
       LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN (
         SELECT b.product_id, b.id AS bomId, b.name AS bomName
         FROM bills_of_materials b
         WHERE b.status = 'ACTIVE'
           AND b.id = (
             SELECT b2.id FROM bills_of_materials b2
             WHERE b2.product_id = b.product_id AND b2.status = 'ACTIVE'
             ORDER BY b2.updated_at DESC, b2.created_at DESC LIMIT 1
           )
       ) bom ON bom.product_id = oi.product_id
       LEFT JOIN manufacturing_bom_routes mbr ON mbr.bom_id = bom.bomId
       LEFT JOIN manufacturing_routes mr ON mr.id = mbr.route_id AND mr.status = 'ACTIVE'
       WHERE so.status NOT IN ('CANCELLED')
         AND ${scope.clause}${siteClause}
       ORDER BY so.date DESC, oi.id
       LIMIT 500`,
      [...scope.params, ...(site?.params ?? [])]
    );
    return rows.map((row) => ({
      ...row,
      productionOrderNumbers: row.productionOrderNumbers ? String(row.productionOrderNumbers).split(',') : [],
      remainingQty: Math.max(0, (Number(row.orderedQty) || 0) - (Number(row.convertedQty) || 0)),
    }));
  }

  /** Create a production order from a sales order item (make-to-order). */
  public async createProductionOrderFromSalesItem(
    orderItemId: string,
    input: CreateProductionOrderFromSalesItemDTO = {}
  ): Promise<ProductionOrder> {
    this.ctx.guardWrites();
    this.ctx.requireAction(MFG_PERM.create);
    const item = (await this.ctx.db.queryAsync<any>(
      `SELECT oi.id AS orderItemId, oi.order_id AS salesOrderId, oi.product_id AS productId,
              oi.quantity_m2 AS quantity, so.customer_id AS customerId, so.branch_id AS branchId,
              so.status AS orderStatus
       FROM order_items oi
       JOIN orders so ON so.id = oi.order_id
       WHERE oi.id = ?`,
      [orderItemId]
    ))[0];
    if (!item) throw new Error('عنصر أمر البيع غير موجود.');
    if (item.orderStatus === 'CANCELLED') throw new Error('لا يمكن إنتاج عنصر من أمر بيع ملغى.');

    const orderedQty = Number(item.quantity) || 0;
    const convertedQty = Number((await this.ctx.db.queryAsync<{ total: number }>(
      `SELECT COALESCE(SUM(quantity), 0) AS total FROM production_orders
       WHERE order_item_id = ? AND status != 'CANCELLED'`,
      [orderItemId]
    ))[0]?.total) || 0;
    const remainingToConvert = Math.max(0, orderedQty - convertedQty);
    if (remainingToConvert <= 1e-6) {
      throw new Error('يوجد أمر إنتاج نشط مرتبط بهذا العنصر بالفعل — تم تحويل الكمية بالكامل.');
    }

    let bomId = input.bomId;
    if (!bomId) {
      bomId = (await this.ctx.db.queryAsync<{ id: string }>(
        `SELECT id FROM bills_of_materials
         WHERE product_id = ? AND status = 'ACTIVE'
         ORDER BY updated_at DESC, created_at DESC LIMIT 1`,
        [item.productId]
      ))[0]?.id;
      if (!bomId) throw new Error('لا توجد قائمة مواد (BOM) نشطة للمنتج المحدد.');
    }

    const quantity = input.quantity ?? remainingToConvert;
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('كمية الإنتاج يجب أن تكون أكبر من صفر.');
    if (quantity - remainingToConvert > 1e-6) {
      throw new Error(`كمية الإنتاج تتجاوز المتبقي غير المحوّل من طلب البيع (${remainingToConvert}).`);
    }
    return this.createProductionOrder({
      productId: item.productId,
      bomId,
      quantity,
      priority: input.priority,
      startDate: input.startDate,
      dueDate: input.dueDate,
      branchId: input.branchId || item.branchId || undefined,
      warehouseId: input.warehouseId,
      siteId: input.siteId,
      projectId: input.projectId,
      operations: input.operations,
      salesOrderId: item.salesOrderId,
      orderItemId: item.orderItemId,
      customerId: item.customerId,
      notes: input.notes,
      requiresApproval: input.requiresApproval,
    });
  }

  /** Audit trail for the order detail page — order events plus child
   *  operation/material events recorded against this order's children. */
  public getAuditTrail(orderId: string): Array<{
    id: string; action: string; userName: string | null; details: string | null; createdAt: string;
    oldValues: string | null; reason: string | null; source: string; status: string;
    approvalReference: string | null; siteId: string | null; entityType: string | null;
  }> {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view']);
    const order = this.getOrderInternal(orderId);
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);

    const childIds = [
      ...this.ctx.db.query<{ id: string }>(`SELECT id FROM production_order_operations WHERE order_id = ?`, [orderId]),
      ...this.ctx.db.query<{ id: string }>(`SELECT id FROM production_order_materials WHERE order_id = ?`, [orderId]),
    ].map((row) => row.id);
    const recordIds = [orderId, ...childIds];

    return this.ctx.db.query<any>(
      `SELECT id, action, user_name AS userName, new_values AS details, old_values AS oldValues,
              reason, COALESCE(source, 'APP') AS source, COALESCE(status, 'SUCCESS') AS status,
              approval_reference AS approvalReference, site_id AS siteId, entity_type AS entityType,
              created_at AS createdAt
       FROM audit_logs WHERE module = 'MANUFACTURING' AND record_id IN (${recordIds.map(() => '?').join(',')})
       ORDER BY created_at ASC, rowid ASC`,
      recordIds
    ).map((r) => ({
      id: r.id,
      action: r.action,
      userName: r.userName ?? null,
      details: r.details ?? null,
      oldValues: r.oldValues ?? null,
      reason: r.reason ?? null,
      source: r.source,
      status: r.status,
      approvalReference: r.approvalReference ?? null,
      siteId: r.siteId ?? null,
      entityType: r.entityType ?? null,
      createdAt: r.createdAt,
    }));
  }

  /** Linked business documents: source sales order, goods receipts that fed
   *  the issue lots, purchase invoices, and spawned rework orders. */
  public getRelatedDocuments(orderId: string): ProductionOrderRelatedDocument[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view']);
    const order = this.getOrderInternal(orderId);
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);

    const related: ProductionOrderRelatedDocument[] = [];

    if (order.salesOrderId) {
      const sales = this.ctx.db.query<any>(
        `SELECT id, order_number, status FROM orders WHERE id = ?`, [order.salesOrderId]
      )[0];
      if (sales) {
        related.push({
          kind: 'SALES_ORDER', id: sales.id, number: sales.order_number,
          label: `أمر البيع ${sales.order_number}`, status: sales.status ?? null,
        });
      }
    }

    for (const grn of this.ctx.db.query<any>(
      `SELECT DISTINCT g.id, g.grn_number, g.status
       FROM material_issue_lots mil
       JOIN goods_receipt_notes g ON g.id = mil.goods_receipt_id
       WHERE mil.production_order_id = ? ORDER BY g.grn_number`,
      [orderId]
    )) {
      related.push({
        kind: 'GOODS_RECEIPT', id: grn.id, number: grn.grn_number,
        label: `سند استلام ${grn.grn_number}`, status: grn.status ?? null,
      });
    }

    for (const inv of this.ctx.db.query<any>(
      `SELECT DISTINCT pi.id, pi.invoice_number, pi.status
       FROM material_issue_lots mil
       JOIN purchase_invoices pi ON pi.id = mil.purchase_id
       WHERE mil.production_order_id = ? ORDER BY pi.invoice_number`,
      [orderId]
    )) {
      related.push({
        kind: 'PURCHASE_INVOICE', id: inv.id, number: inv.invoice_number,
        label: `فاتورة شراء ${inv.invoice_number}`, status: inv.status ?? null,
      });
    }

    for (const rework of this.getReworkOrders(orderId)) {
      related.push({
        kind: 'REWORK_ORDER', id: rework.id, number: rework.orderNumber,
        label: `أمر إعادة عمل ${rework.orderNumber}`, status: rework.status ?? null,
      });
    }

    return related;
  }
}
