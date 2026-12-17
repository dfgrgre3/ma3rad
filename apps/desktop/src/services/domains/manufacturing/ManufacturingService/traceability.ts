import { v4 as uuidv4 } from 'uuid';
import type { ManufacturingContext } from './context';
import type { ProductionOrdersModule } from './productionOrders';
import type {
  CreateRecallDTO, GenealogyAffectedBatch, GenealogyBatchNode, GenealogyInvestigation,
  GenealogyInvestigationInput, GenealogyMap, GenealogyMapEdge, GenealogyMapNode,
  MaterialTraceability, OrderTraceability, RecallAffectedItem, RecallRecord, RecallSimulation,
  RecallSourceInput, TraceabilitySearchHit,
} from './types';

const newId = (prefix: string) => `${prefix}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

/**
 * Lot genealogy queries. material_issue_lots records which FIFO cost layer
 * (→ goods receipt / supplier / raw batch) fed each production issue, and
 * which produced batch consumed it — giving both forward traceability
 * (finished batch → raw supplier) and backward traceability
 * (raw receipt/GRN → finished batches → customers).
 */
export class TraceabilityModule {
  private readonly ctx: ManufacturingContext;
  private readonly orders: ProductionOrdersModule;
  constructor(ctx: ManufacturingContext, orders: ProductionOrdersModule) {
    this.ctx = ctx;
    this.orders = orders;
  }

  /** Everything needed to trace one production order end-to-end. */
  public getOrderTraceability(orderId: string): OrderTraceability {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view']);
    const order = this.orders.getOrderInternal(orderId);
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);

    const producedBatches = this.ctx.db.query<any>(
      `SELECT id, batch_number AS batchNumber, quantity_m2 AS quantity,
              quantity_remaining_m2 AS quantityRemaining,
              production_date AS productionDate, received_date AS receivedDate,
              expiry_date AS expiryDate, coa_url AS coaUrl, coa_result AS coaResult
       FROM product_batches WHERE production_order_id = ? ORDER BY created_at`,
      [orderId]
    );

    const materials = this.ctx.db.query<any>(
      `SELECT mil.component_product_id AS componentProductId,
              p.name AS componentName,
              SUM(mil.quantity) AS quantity,
              MAX(mil.supplier_id) AS supplierId,
              MAX(s.name) AS supplierName,
              MAX(mil.goods_receipt_id) AS goodsReceiptId,
              MAX(mil.purchase_id) AS purchaseId,
              MAX(pi.invoice_number) AS purchaseNumber,
              MAX(gr.grn_number) AS goodsReceiptNumber,
              MAX(mil.produced_batch_id) AS producedBatchId,
              MAX(pb.batch_number) AS producedBatchNumber,
              MAX(rawpb.batch_number) AS batchNumber,
              MAX(rawpb.expiry_date) AS expiryDate,
              MAX(rawpb.coa_url) AS coaUrl,
              MAX(rawpb.coa_result) AS coaResult
       FROM material_issue_lots mil
       JOIN products p ON p.id = mil.component_product_id
       LEFT JOIN suppliers s ON s.id = mil.supplier_id
       LEFT JOIN product_batches pb ON pb.id = mil.produced_batch_id
       LEFT JOIN inventory_cost_layers icl ON icl.id = mil.cost_layer_id
       LEFT JOIN product_batches rawpb ON rawpb.id = icl.batch_id
       LEFT JOIN goods_receipt_notes gr ON gr.id = COALESCE(mil.goods_receipt_id, icl.goods_receipt_id)
       LEFT JOIN purchase_invoices pi ON pi.id = COALESCE(mil.purchase_id, icl.purchase_invoice_id)
       WHERE mil.production_order_id = ?
       GROUP BY mil.component_product_id, mil.supplier_id, mil.goods_receipt_id, mil.purchase_id, mil.produced_batch_id
       ORDER BY componentName`,
      [orderId]
    );

    // Operators: everyone assigned to an operation, with logged labor minutes.
    const operatorRows = this.ctx.db.query<any>(
      `SELECT op.operator_id AS employeeId, emp.full_name AS name,
              COALESCE(SUM(l.minutes), 0) AS minutes
       FROM production_order_operations op
       JOIN employees emp ON emp.id = op.operator_id
       LEFT JOIN production_operation_labor l ON l.operation_id = op.id AND l.employee_id = op.operator_id
       WHERE op.order_id = ? AND op.operator_id IS NOT NULL
       GROUP BY op.operator_id`,
      [orderId]
    );

    const qualityChecks = this.ctx.db.query<any>(
      `SELECT id, inspection_type AS inspectionType, result,
              quantity_inspected AS quantityInspected, quantity_accepted AS quantityAccepted,
              quantity_rejected AS quantityRejected, disposition, disposition_qty AS dispositionQty,
              operation_id AS operationId
       FROM manufacturing_quality_checks WHERE production_order_id = ? ORDER BY created_at`,
      [orderId]
    );

    const operations = this.ctx.db.query<any>(
      `SELECT op.id, op.sequence, op.operation_name AS operationName, op.work_center_id AS workCenterId,
              w.name AS workCenterName, op.status, op.operator_id AS operatorId, emp.full_name AS operatorName,
              op.planned_minutes AS plannedMinutes, op.actual_minutes AS actualMinutes,
              op.started_at AS startedAt, op.completed_at AS completedAt
       FROM production_order_operations op
       LEFT JOIN work_centers w ON w.id = op.work_center_id
       LEFT JOIN employees emp ON emp.id = op.operator_id
       WHERE op.order_id = ? ORDER BY op.sequence`, [orderId]
    ).map((row) => ({
      id: row.id, sequence: Number(row.sequence) || 0, operationName: row.operationName ?? null,
      workCenterId: row.workCenterId ?? null, workCenterName: row.workCenterName ?? null,
      machineId: row.workCenterId ?? null, status: row.status,
      operatorName: row.operatorName ?? null,
      plannedMinutes: Number(row.plannedMinutes) || 0, actualMinutes: Number(row.actualMinutes) || 0,
      startedAt: row.startedAt ?? null, completedAt: row.completedAt ?? null,
    }));

    const serials = this.ctx.db.query<any>(
      `SELECT s.id, s.serial_number AS serialNumber, p.name AS productName, s.status, s.produced_at AS producedAt
       FROM manufacturing_serial_numbers s LEFT JOIN products p ON p.id = s.product_id
       WHERE s.production_order_id = ? ORDER BY s.created_at`, [orderId]
    ).map((row) => ({
      id: row.id, serialNumber: row.serialNumber, productName: row.productName || '',
      status: row.status, producedAt: row.producedAt ?? null,
    }));

    const packaging = this.ctx.db.query<any>(
      `SELECT id AS unitId, code, sscc, unit_type AS unitType, parent_id AS parentId, lot_ref AS lotRef,
              qty AS quantity, expiry_date AS expiryDate, status
       FROM load_units WHERE source_type = 'PRODUCTION_ORDER' AND source_id = ?
       ORDER BY created_at`, [orderId]
    ).map((row) => ({
      unitId: row.unitId, code: row.code, sscc: row.sscc, unitType: row.unitType,
      parentId: row.parentId ?? null, lotRef: row.lotRef ?? null,
      quantity: Number(row.quantity) || 0, expiryDate: row.expiryDate ?? null, status: row.status,
    }));

    let shipments: NonNullable<OrderTraceability['shipments']> = [];
    if (order.salesOrderId) {
      try {
        shipments = this.ctx.db.query<any>(
          `SELECT DISTINCT ls.shipment_number AS shipmentNumber, ls.status,
                  c.name AS customerName, ls.arrived_at AS deliveredAt
           FROM logistics_shipments ls
           JOIN logistics_shipment_deliveries lsd ON lsd.shipment_id = ls.id
           JOIN deliveries dl ON dl.id = lsd.delivery_id
           LEFT JOIN customers c ON c.id = dl.customer_id
           WHERE dl.order_id = ?`, [order.salesOrderId]
        ).map((row) => ({
          shipmentNumber: row.shipmentNumber, status: row.status,
          customerName: row.customerName ?? null, deliveredAt: row.deliveredAt ?? null,
        }));
      } catch { shipments = []; }
    }

    const customerId = order.salesOrderId
      ? this.ctx.db.query<{ customerId: string | null }>('SELECT customer_id AS customerId FROM orders WHERE id = ?', [order.salesOrderId])[0]?.customerId ?? null
      : null;

    const reworkOrders = this.orders.getReworkOrders(orderId).map((row) => ({
      id: row.id, orderNumber: row.orderNumber, quantity: row.quantity, status: row.status,
    }));

    const sales = order.salesOrderId
      ? this.ctx.db.query<{ orderNumber: string; customerName: string | null }>(
        `SELECT so.order_number AS orderNumber, c.name AS customerName
         FROM orders so LEFT JOIN customers c ON c.id = so.customer_id WHERE so.id = ?`,
        [order.salesOrderId]
      )[0]
      : null;

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      productId: order.productId,
      productName: order.productName || '',
      quantity: Number(order.quantity) || 0,
      producedQty: Number((order as any).producedQty || 0),
      status: order.status,
      branchId: order.branchId,
      warehouseId: order.warehouseId || null,
      salesOrderId: order.salesOrderId || null,
      salesOrderNumber: sales?.orderNumber || order.salesOrderNumber || null,
      customerId,
      customerName: sales?.customerName || order.customerName || null,
      producedBatches: producedBatches.map((row) => ({
        id: row.id, batchNumber: row.batchNumber,
        quantity: Number(row.quantity) || 0, quantityRemaining: Number(row.quantityRemaining) || 0,
        productionDate: row.productionDate || null, receivedDate: row.receivedDate || null,
        expiryDate: row.expiryDate ?? null, coaUrl: row.coaUrl ?? null, coaResult: row.coaResult ?? null,
      })),
      materials: materials.map((row) => ({
        componentProductId: row.componentProductId,
        componentName: row.componentName || row.componentProductId,
        quantity: Number(row.quantity) || 0,
        supplierId: row.supplierId || null,
        supplierName: row.supplierName || null,
        goodsReceiptId: row.goodsReceiptId || null,
        goodsReceiptNumber: row.goodsReceiptNumber || null,
        purchaseId: row.purchaseId || null,
        purchaseNumber: row.purchaseNumber || null,
        producedBatchId: row.producedBatchId || null,
        producedBatchNumber: row.producedBatchNumber || null,
        batchNumber: row.batchNumber || null,
        expiryDate: row.expiryDate || null,
        coaUrl: row.coaUrl || null,
        coaResult: row.coaResult || null,
      })),
      operations,
      serials,
      packaging,
      shipments,
      operators: operatorRows.map((row) => ({
        employeeId: row.employeeId,
        name: row.name || row.employeeId,
        minutes: Number(row.minutes) || 0,
      })),
      qualityChecks: qualityChecks.map((row) => ({
        id: row.id, inspectionType: row.inspectionType, result: row.result,
        quantityInspected: Number(row.quantityInspected) || 0,
        quantityAccepted: Number(row.quantityAccepted) || 0,
        quantityRejected: Number(row.quantityRejected) || 0,
        disposition: row.disposition || 'NONE',
        dispositionQty: Number(row.dispositionQty) || 0,
        operationId: row.operationId ?? null,
      })),
      reworkOrders,
    };
  }

  /**
   * Backward traceability: given a raw-material identifier — a goods receipt
   * id, a purchase id, a supplier id, or a raw product_batches id — list the
   * finished production batches that consumed it, with their orders and
   * customers.
   */
  public getMaterialTraceability(filter: {
    goodsReceiptId?: string;
    purchaseId?: string;
    supplierId?: string;
    productBatchId?: string;
  }): MaterialTraceability[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view']);

    // Resolve a raw product_batches id to the cost layers tagged with it.
    let layerIds: string[] = [];
    if (filter.productBatchId) {
      layerIds = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM inventory_cost_layers WHERE batch_id = ?`,
        [filter.productBatchId]
      ).map((row) => row.id);
      if (layerIds.length === 0) return [];
    }

    const conditions: string[] = ['mil.produced_batch_id IS NOT NULL'];
    const params: string[] = [];
    if (filter.goodsReceiptId) { conditions.push('mil.goods_receipt_id = ?'); params.push(filter.goodsReceiptId); }
    if (filter.purchaseId) { conditions.push('mil.purchase_id = ?'); params.push(filter.purchaseId); }
    if (filter.supplierId) { conditions.push('mil.supplier_id = ?'); params.push(filter.supplierId); }
    if (layerIds.length > 0) {
      conditions.push(`mil.cost_layer_id IN (${layerIds.map(() => '?').join(',')})`);
      params.push(...layerIds);
    }
    if (conditions.length === 1 && layerIds.length === 0) {
      throw new Error('حدد سند استلام أو مشتريات أو مورد أو تشغيلة خامة للتتبع.');
    }

    const rows = this.ctx.db.query<any>(
      `SELECT mil.component_product_id AS componentProductId,
              p.name AS componentName,
              MAX(mil.goods_receipt_id) AS goodsReceiptId,
              MAX(mil.supplier_id) AS supplierId,
              MAX(s.name) AS supplierName,
              pb.id AS batchId, pb.batch_number AS batchNumber,
              pb.quantity_m2 AS quantity, pb.production_date AS producedDate,
              pb.expiry_date AS expiryDate, pb.coa_url AS coaUrl,
              fp.name AS productName,
              po.id AS orderId, po.order_number AS orderNumber,
              c.name AS customerName
       FROM material_issue_lots mil
       JOIN products p ON p.id = mil.component_product_id
       LEFT JOIN suppliers s ON s.id = mil.supplier_id
       JOIN product_batches pb ON pb.id = mil.produced_batch_id
       JOIN production_orders po ON po.id = mil.production_order_id
       JOIN products fp ON fp.id = po.product_id
       LEFT JOIN customers c ON c.id = po.customer_id
       WHERE ${conditions.join(' AND ')}
       GROUP BY pb.id, po.id
       ORDER BY pb.production_date DESC`,
      params
    );

    // Branch-scope the results per order: rows outside the actor's scope are
    // skipped rather than leaked through the aggregate query.
    const grouped = new Map<string, MaterialTraceability>();
    for (const row of rows) {
      const orderBranch = this.ctx.db.query<{ branchId: string | null }>(
        `SELECT branch_id AS branchId FROM production_orders WHERE id = ?`, [row.orderId]
      )[0];
      if (orderBranch?.branchId) {
        try { this.ctx.branchAccess.requireBranchAccess(orderBranch.branchId, actor); }
        catch { continue; }
      }
      const key = `${row.componentProductId}|${row.goodsReceiptId || ''}|${row.supplierId || ''}`;
      const entry: MaterialTraceability = grouped.get(key) || {
        componentProductId: row.componentProductId,
        componentName: row.componentName || row.componentProductId,
        goodsReceiptId: row.goodsReceiptId || null,
        supplierId: row.supplierId || null,
        supplierName: row.supplierName || null,
        producedBatches: [],
      };
      entry.producedBatches.push({
        batchId: row.batchId,
        batchNumber: row.batchNumber,
        productName: row.productName || '',
        orderId: row.orderId,
        orderNumber: row.orderNumber,
        customerName: row.customerName || null,
        quantity: Number(row.quantity) || 0,
        producedDate: row.producedDate || null,
        expiryDate: row.expiryDate ?? null, coaUrl: row.coaUrl ?? null,
      });
      grouped.set(key, entry);
    }
    return [...grouped.values()];
  }

  /**
   * Unified genealogy investigation. Seeds from an order, a batch record, a
   * serial number or a product batch and answers "what else is affected?" by
   * joining sibling batch records, quality checks, signed deviations and the
   * component lots shared with batches in other orders.
   */
  public investigateGenealogy(input: GenealogyInvestigationInput): GenealogyInvestigation {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view']);
    const { orderId, seed } = this.resolveInvestigationSeed(input);
    const base = this.getOrderTraceability(orderId);

    const batchRows = this.ctx.db.query<any>(
      `SELECT b.id, b.batch_number AS batchNumber, b.status,
              b.expected_yield AS expectedYield, b.actual_yield AS actualYield,
              (SELECT COUNT(*) FROM manufacturing_batch_readings r WHERE r.batch_id = b.id) AS readings
       FROM manufacturing_batch_records b
       WHERE b.production_order_id = ? ORDER BY b.created_at, b.id`,
      [orderId],
    );
    const batchIds: string[] = batchRows.map((row) => row.id);
    const deviationRows = batchIds.length
      ? this.ctx.db.query<any>(
        `SELECT batch_id AS batchId, status FROM manufacturing_batch_deviations
         WHERE batch_id IN (${batchIds.map(() => '?').join(',')})`,
        batchIds,
      )
      : [];
    const deviationsByBatch = new Map<string, any[]>();
    for (const row of deviationRows) {
      deviationsByBatch.set(row.batchId, [...(deviationsByBatch.get(row.batchId) || []), row]);
    }
    const batches: GenealogyBatchNode[] = batchRows.map((row) => {
      const own = deviationsByBatch.get(row.id) || [];
      return {
        id: row.id,
        batchNumber: row.batchNumber,
        status: row.status,
        expectedYield: Number(row.expectedYield) || 0,
        actualYield: Number(row.actualYield) || 0,
        readings: Number(row.readings) || 0,
        deviationsOpen: own.filter((d) => d.status === 'OPEN').length,
        deviationsAccepted: own.filter((d) => d.status === 'ACCEPTED').length,
      };
    });

    const serials = this.ctx.db.query<any>(
      `SELECT s.id, s.serial_number AS serialNumber, s.status,
              (SELECT COUNT(*) FROM manufacturing_assembly_components c WHERE c.serial_id = s.id) AS components
       FROM manufacturing_serial_numbers s WHERE s.production_order_id = ? ORDER BY s.created_at, s.id`,
      [orderId],
    ).map((row) => ({ id: row.id, serialNumber: row.serialNumber, status: row.status, components: Number(row.components) || 0 }));

    const genealogyRows = batchIds.length
      ? this.ctx.db.query<any>(
        `SELECT g.component_product_id AS componentProductId, p.name AS componentName,
                g.component_batch_id AS componentBatchId, SUM(g.quantity) AS quantity
         FROM manufacturing_batch_genealogy g
         JOIN products p ON p.id = g.component_product_id
         WHERE g.batch_id IN (${batchIds.map(() => '?').join(',')})
         GROUP BY g.component_product_id, g.component_batch_id
         ORDER BY componentName`,
        batchIds,
      )
      : [];
    const components: GenealogyInvestigation['components'] = [
      ...genealogyRows.map((row) => ({
        componentProductId: row.componentProductId,
        componentName: row.componentName || row.componentProductId,
        componentBatchId: row.componentBatchId ?? null,
        quantity: Number(row.quantity) || 0,
        source: 'GENEALOGY' as const,
      })),
      ...base.materials.map((material) => ({
        componentProductId: material.componentProductId,
        componentName: material.componentName,
        componentBatchId: material.producedBatchId,
        quantity: material.quantity,
        source: 'ISSUE' as const,
      })),
    ];

    const componentBatchIds = [...new Set(genealogyRows.map((row) => row.componentBatchId).filter(Boolean))] as string[];
    let affectedBatches: GenealogyAffectedBatch[] = [];
    if (componentBatchIds.length && batchIds.length) {
      const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
      const rows = this.ctx.db.query<any>(
        `SELECT g.batch_id AS batchId, b.batch_number AS batchNumber,
                o.id AS orderId, o.order_number AS orderNumber, p.name AS productName, b.status,
                g.component_product_id AS componentProductId, cp.name AS componentName,
                g.component_batch_id AS componentBatchId
         FROM manufacturing_batch_genealogy g
         JOIN manufacturing_batch_records b ON b.id = g.batch_id
         JOIN production_orders o ON o.id = b.production_order_id
         JOIN products p ON p.id = o.product_id
         JOIN products cp ON cp.id = g.component_product_id
         WHERE g.component_batch_id IN (${componentBatchIds.map(() => '?').join(',')})
           AND g.batch_id NOT IN (${batchIds.map(() => '?').join(',')})
           AND ${scope.clause}
         GROUP BY g.batch_id, g.component_product_id, g.component_batch_id
         ORDER BY b.batch_number`,
        [...componentBatchIds, ...batchIds, ...scope.params],
      );
      affectedBatches = rows.map((row) => ({
        batchId: row.batchId,
        batchNumber: row.batchNumber,
        orderId: row.orderId,
        orderNumber: row.orderNumber,
        productName: row.productName,
        status: row.status,
        sharedComponentProductId: row.componentProductId,
        sharedComponentName: row.componentName || row.componentProductId,
        sharedComponentBatchId: row.componentBatchId ?? null,
      }));
    }

    const deviations = {
      open: deviationRows.filter((d) => d.status === 'OPEN').length,
      accepted: deviationRows.filter((d) => d.status === 'ACCEPTED').length,
      rejected: deviationRows.filter((d) => d.status === 'REJECTED').length,
    };
    const producedLots = base.producedBatches.map((batch) => ({
      id: batch.id, batchNumber: batch.batchNumber,
      quantity: batch.quantity, quantityRemaining: batch.quantityRemaining,
    }));

    // QMS linkage: nonconformances of the order/product, holds on its lots and
    // open complaints of the customer on the linked sales order.
    const ncScope = this.ctx.branchAccess.sqlScope('n.branch_id', undefined, actor);
    const nonconformances = this.ctx.db.query<any>(
      `SELECT n.id, n.code, n.item_name AS itemName, n.severity, n.status,
              n.batch_ref AS batchRef, n.created_at AS createdAt
       FROM qms_nonconformances n
       WHERE (n.production_order_id = ? OR n.product_id = ?) AND ${ncScope.clause}
       ORDER BY n.created_at DESC LIMIT 50`,
      [orderId, base.productId, ...ncScope.params],
    ).map((row) => ({
      id: row.id, code: row.code, itemName: row.itemName, severity: row.severity,
      status: row.status, batchRef: row.batchRef ?? null, createdAt: row.createdAt,
    }));
    const lotIds = producedLots.map((lot) => lot.id);
    const batchHolds = lotIds.length
      ? this.ctx.db.query<any>(
        `SELECT id, batch_id AS batchId, quantity, reason, status, created_at AS createdAt
         FROM qms_batch_holds WHERE batch_id IN (${lotIds.map(() => '?').join(',')})
         ORDER BY created_at DESC`, lotIds,
      ).map((row) => ({
        id: row.id, batchId: row.batchId ?? null, quantity: Number(row.quantity) || 0,
        reason: row.reason, status: row.status, createdAt: row.createdAt,
      }))
      : [];
    const customerId = base.salesOrderId
      ? this.ctx.db.query<{ customerId: string | null }>('SELECT customer_id AS customerId FROM orders WHERE id = ?', [base.salesOrderId])[0]?.customerId ?? null
      : null;
    const complaints = customerId
      ? this.ctx.db.query<any>(
        `SELECT id, subject, severity, status, created_at AS createdAt
         FROM customer_complaints
         WHERE customer_id = ? AND status IN ('OPEN','IN_PROGRESS')
         ORDER BY created_at DESC LIMIT 20`, [customerId],
      ).map((row) => ({ id: row.id, subject: row.subject, severity: row.severity, status: row.status, createdAt: row.createdAt }))
      : [];

    const findings: string[] = [];
    if (deviations.open > 0) findings.push(`${deviations.open} انحراف تشغيلة مفتوح بانتظار التوقيع — يمنع إفراج الدفعات.`);
    const openNonconformances = nonconformances.filter((row) => row.status !== 'CLOSED');
    if (openNonconformances.length > 0) findings.push(`${openNonconformances.length} عدم مطابقة QMS مفتوحة مرتبطة بالأمر أو المنتج.`);
    const activeHolds = batchHolds.filter((row) => row.status === 'HELD');
    if (activeHolds.length > 0) findings.push(`${activeHolds.length} حجز جودة نشط على دفعات المنتج — يمنع الصرف أو البيع حتى الفك.`);
    if (complaints.length > 0) findings.push(`${complaints.length} شكوى عميل مفتوحة لنفس العميل — اربطها بالتحقيق قبل الحكم على الدفعة.`);
    if (affectedBatches.length > 0) findings.push(`${affectedBatches.length} دفعة في أوامر أخرى استهلكت نفس دُفعات المكونات — راجعها لاحتمال انتقال التلوث.`);
    const failedQuality = base.qualityChecks.filter((check) => check.result === 'FAIL' || check.result === 'REJECTED');
    if (failedQuality.length > 0) findings.push(`${failedQuality.length} فحص جودة بنتيجة فشل/رفض على أمر الإنتاج.`);
    const shipped = producedLots.filter((lot) => lot.quantityRemaining < lot.quantity);
    if (shipped.length > 0) {
      findings.push(`${shipped.length} دفعة منتج جرى صرف جزء منها من المخزون${base.customerName ? ` — العميل المرتبط: ${base.customerName}` : ''}.`);
    }
    if (serials.length > 0) findings.push(`${serials.length} رقم تسلسلي مرتبط بالأمر (مع مكونات التجميع المسجلة).`);
    if (findings.length === 0) findings.push('لا توجد مؤشرات خطر: لا انحرافات مفتوحة ولا دفعات مشتركة مع أوامر أخرى.');

    return {
      seed,
      order: {
        id: base.orderId, orderNumber: base.orderNumber, status: base.status, productName: base.productName,
        quantity: base.quantity, producedQty: base.producedQty, branchId: base.branchId,
        salesOrderNumber: base.salesOrderNumber, customerName: base.customerName,
      },
      batches,
      serials,
      quality: base.qualityChecks.map((check) => ({
        id: check.id, inspectionType: check.inspectionType, result: check.result,
        disposition: check.disposition, quantityRejected: check.quantityRejected,
      })),
      deviations,
      components,
      affectedBatches,
      nonconformances,
      batchHolds,
      complaints,
      producedLots,
      findings,
    };
  }

  // ── Unified search / visual genealogy map ───────────────────────────────

  /** Search by lot number, serial, production order or goods-receipt document. */
  public searchTraceability(term: string): TraceabilitySearchHit[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view']);
    const q = term?.trim();
    if (!q) throw new Error('أدخل رقم Lot أو Serial أو أمر إنتاج أو مستند استلام.');
    const like = `%${q}%`;
    const hits: TraceabilitySearchHit[] = [];

    const orderScope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    for (const row of this.ctx.db.query<any>(
      `SELECT o.id, o.order_number AS orderNumber, p.name AS productName, o.status
       FROM production_orders o JOIN products p ON p.id = o.product_id
       WHERE ${orderScope.clause} AND (o.order_number LIKE ? OR o.id LIKE ?)
       ORDER BY o.created_at DESC LIMIT 10`, [...orderScope.params, like, like])) {
      hits.push({ kind: 'ORDER', id: row.id, label: row.orderNumber, detail: `${row.productName} · ${row.status}` });
    }
    for (const row of this.ctx.db.query<any>(
      `SELECT s.id, s.serial_number AS serialNumber, s.production_order_id AS orderId, o.order_number AS orderNumber
       FROM manufacturing_serial_numbers s LEFT JOIN production_orders o ON o.id = s.production_order_id
       WHERE o.id IS NOT NULL AND ${orderScope.clause} AND (s.serial_number LIKE ? OR s.id LIKE ?)
       ORDER BY s.created_at DESC LIMIT 10`, [...orderScope.params, like, like])) {
      hits.push({ kind: 'SERIAL', id: row.id, label: row.serialNumber, detail: row.orderNumber ? `أمر ${row.orderNumber}` : null });
    }
    try {
      const grScope = this.ctx.branchAccess.sqlScope('w.branch_id', undefined, actor);
      for (const row of this.ctx.db.query<any>(
        `SELECT gr.id, gr.grn_number AS grnNumber, gr.date, s.name AS supplierName
         FROM goods_receipt_notes gr JOIN warehouses w ON w.id = gr.warehouse_id
         LEFT JOIN suppliers s ON s.id = gr.supplier_id
         WHERE ${grScope.clause} AND (gr.grn_number LIKE ? OR gr.id LIKE ?)
         ORDER BY gr.date DESC LIMIT 10`, [...grScope.params, like, like])) {
        hits.push({ kind: 'GOODS_RECEIPT', id: row.id, label: row.grnNumber, detail: `${row.supplierName || ''} ${row.date || ''}`.trim() });
      }
    } catch { /* older database without goods receipt scope */ }
    try {
      const pbScope = this.ctx.branchAccess.sqlScope('w.branch_id', undefined, actor);
      for (const row of this.ctx.db.query<any>(
        `SELECT pb.id, pb.batch_number AS batchNumber, p.name AS productName, pb.expiry_date AS expiryDate
         FROM product_batches pb JOIN warehouses w ON w.id = pb.warehouse_id JOIN products p ON p.id = pb.product_id
         WHERE ${pbScope.clause} AND (pb.batch_number LIKE ? OR pb.id LIKE ?)
         ORDER BY pb.created_at DESC LIMIT 10`, [...pbScope.params, like, like])) {
        hits.push({ kind: 'LOT', id: row.id, label: row.batchNumber, detail: `${row.productName}${row.expiryDate ? ` · صلاحية ${row.expiryDate}` : ''}` });
      }
    } catch { /* product_batches may predate warehouse scope */ }
    return hits;
  }

  /** Visual supplier → material → order → batch → package/shipment → customer map. */
  public getGenealogyMap(orderId: string): GenealogyMap {
    const trace = this.getOrderTraceability(orderId);
    const nodes = new Map<string, GenealogyMapNode>();
    const edges: GenealogyMapEdge[] = [];
    const add = (node: GenealogyMapNode) => { nodes.set(node.id, node); return node.id; };
    const edge = (from: string, to: string, label?: string) => edges.push({ from, to, label: label ?? null });
    const root = add({ id: `order:${orderId}`, kind: 'PRODUCTION_ORDER', label: trace.orderNumber, meta: trace.productName });
    for (const m of trace.materials) {
      const materialId = `mat:${m.componentProductId}:${m.batchNumber || m.producedBatchNumber || ''}`;
      if (m.supplierName) {
        const supplierId = add({ id: `sup:${m.supplierId || m.supplierName}`, kind: 'SUPPLIER', label: m.supplierName });
        edge(supplierId, materialId, 'يزود');
      }
      if (m.goodsReceiptNumber || m.goodsReceiptId) {
        const grnId = add({ id: `grn:${m.goodsReceiptId}`, kind: 'GOODS_RECEIPT', label: m.goodsReceiptNumber || m.goodsReceiptId || '', meta: m.purchaseNumber || null });
        edge(grnId, materialId, 'استلام');
      }
      add({ id: materialId, kind: 'MATERIAL_BATCH', label: m.componentName, meta: m.batchNumber || m.producedBatchNumber || null });
      edge(materialId, root, `صرف ${m.quantity}`);
    }
    for (const b of trace.producedBatches) {
      const id = add({ id: `pbatch:${b.id}`, kind: 'PRODUCT_BATCH', label: b.batchNumber, meta: `متبقٍ ${b.quantityRemaining}/${b.quantity}` });
      edge(root, id, 'ينتج');
    }
    for (const s of trace.serials || []) {
      const id = add({ id: `serial:${s.id}`, kind: 'SERIAL', label: s.serialNumber, meta: s.status });
      edge(root, id, 'تسلسل');
    }
    for (const p of trace.packaging || []) {
      const id = add({ id: `pkg:${p.unitId}`, kind: 'PACKAGE', label: p.code, meta: `${p.unitType} · ${p.quantity}` });
      edge(root, id, 'تعبئة');
      if (p.parentId) edge(`pkg:${p.parentId}`, id, 'داخل');
    }
    for (const s of trace.shipments || []) {
      const id = add({ id: `ship:${s.shipmentNumber}`, kind: 'SHIPMENT', label: s.shipmentNumber, meta: s.status });
      edge(root, id, 'شحن');
      if (s.customerName) {
        const cid = add({ id: `cus:${s.customerName}`, kind: 'CUSTOMER', label: s.customerName });
        edge(id, cid, 'تسليم');
      }
    }
    if (trace.customerName) {
      const cid = add({ id: `cus:${trace.customerId || trace.customerName}`, kind: 'CUSTOMER', label: trace.customerName });
      edge(root, cid, trace.salesOrderNumber ? `أمر بيع ${trace.salesOrderNumber}` : 'عميل');
    }
    return { rootId: root, nodes: [...nodes.values()], edges };
  }

  // ── Recall simulation / records ─────────────────────────────────────────

  private shipmentsForSalesOrder(salesOrderId: string | null): string[] {
    if (!salesOrderId) return [];
    try {
      return this.ctx.db.query<any>(
        `SELECT DISTINCT ls.shipment_number AS shipmentNumber
         FROM logistics_shipments ls
         JOIN logistics_shipment_deliveries lsd ON lsd.shipment_id = ls.id
         JOIN deliveries dl ON dl.id = lsd.delivery_id
         WHERE dl.order_id = ?`, [salesOrderId]).map((r) => r.shipmentNumber);
    } catch { return []; }
  }

  /** What would a recall of this lot/serial/order/product-batch affect? Writes nothing. */
  public simulateRecall(input: RecallSourceInput): RecallSimulation {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view']);
    if (!input?.sourceId) throw new Error('حدد المصدر المطلوب تحليل أثره.');
    const orderHits = new Map<string, { quantity: number; batchId?: string | null; batchNumber?: string | null }>();
    let sourceLabel = input.sourceId;
    const addOrder = (orderId: string, quantity = 0, batchId?: string | null, batchNumber?: string | null) => {
      const current = orderHits.get(orderId);
      if (current) current.quantity += quantity;
      else orderHits.set(orderId, { quantity, batchId: batchId ?? null, batchNumber: batchNumber ?? null });
    };

    if (input.sourceType === 'ORDER') {
      const trace = this.getOrderTraceability(input.sourceId);
      sourceLabel = trace.orderNumber;
      addOrder(trace.orderId, trace.producedQty || trace.quantity);
    } else if (input.sourceType === 'SERIAL') {
      const row = this.ctx.db.query<any>(
        `SELECT s.id, s.serial_number AS serialNumber, s.production_order_id AS orderId, o.order_number AS orderNumber
         FROM manufacturing_serial_numbers s JOIN production_orders o ON o.id = s.production_order_id WHERE s.id = ? OR s.serial_number = ?`,
        [input.sourceId, input.sourceId])[0];
      if (!row) throw new Error('الرقم التسلسلي غير موجود أو غير مرتبط بأمر إنتاج.');
      sourceLabel = row.serialNumber;
      addOrder(row.orderId);
    } else if (input.sourceType === 'PRODUCT_BATCH') {
      const row = this.ctx.db.query<any>(
        `SELECT id, batch_number AS batchNumber, production_order_id AS orderId FROM product_batches WHERE id = ? OR batch_number = ?`,
        [input.sourceId, input.sourceId])[0];
      if (!row) throw new Error('دفعة المنتج غير موجودة.');
      sourceLabel = row.batchNumber;
      if (row.orderId) addOrder(row.orderId, 0, row.id, row.batchNumber);
      else {
        for (const entry of this.getMaterialTraceability({ productBatchId: row.id })) {
          for (const batch of entry.producedBatches) addOrder(batch.orderId, batch.quantity, batch.batchId, batch.batchNumber);
        }
      }
    } else if (input.sourceType === 'MATERIAL_BATCH') {
      const row = this.ctx.db.query<any>(`SELECT id, batch_number AS batchNumber, product_id AS productId FROM product_batches WHERE id = ? OR batch_number = ?`,
        [input.sourceId, input.sourceId])[0];
      if (!row) throw new Error('تشغيلة الخامة غير موجودة.');
      sourceLabel = row.batchNumber;
      for (const entry of this.getMaterialTraceability({ productBatchId: row.id })) {
        for (const batch of entry.producedBatches) addOrder(batch.orderId, batch.quantity, batch.batchId, batch.batchNumber);
      }
      if (orderHits.size === 0) {
        // The lot may not have been issued yet: report the source itself.
        const product = this.ctx.db.query<any>('SELECT name FROM products WHERE id = ?', [row.productId])[0];
        return {
          sourceType: input.sourceType, sourceId: input.sourceId, sourceLabel,
          affectedOrders: 0, affectedProducts: product ? 1 : 0, affectedCustomers: 0, affectedSites: 0,
          totalQuantity: 0, shipments: [], items: [], orders: [],
        };
      }
    } else {
      throw new Error('نوع مصدر الاستدعاء غير صالح.');
    }

    const orders = [...orderHits.entries()].map(([orderId, hit]) => {
      const row = this.ctx.db.query<any>(
        `SELECT o.id AS orderId, o.order_number AS orderNumber, p.name AS productName,
                COALESCE(o.customer_id, so.customer_id) AS customerId, c.name AS customerName, o.site_id AS siteId,
                s.name AS siteName, o.sales_order_id AS salesOrderId, o.status,
                o.quantity AS orderQuantity, COALESCE(o.produced_qty, 0) AS producedQty
         FROM production_orders o JOIN products p ON p.id = o.product_id
         LEFT JOIN orders so ON so.id = o.sales_order_id
         LEFT JOIN customers c ON c.id = COALESCE(o.customer_id, so.customer_id)
         LEFT JOIN sites s ON s.id = o.site_id
         WHERE o.id = ?`, [orderId])[0];
      if (!row) return null;
      const quantity = hit.quantity || Number(row.producedQty) || Number(row.orderQuantity) || 0;
      return { ...row, quantity, batchId: hit.batchId ?? null, batchNumber: hit.batchNumber ?? null };
    }).filter(Boolean) as Array<any>;

    const items: RecallAffectedItem[] = [];
    const productSeen = new Set<string>();
    const customerSeen = new Set<string>();
    const siteSeen = new Set<string>();
    const shipments = new Set<string>();
    for (const order of orders) {
      const shipmentNumbers = this.shipmentsForSalesOrder(order.salesOrderId);
      shipmentNumbers.forEach((s) => shipments.add(s));
      items.push({
        itemKind: 'PRODUCT', productId: order.productName, productName: order.productName,
        batchId: order.batchId, batchNumber: order.batchNumber, orderId: order.orderId, orderNumber: order.orderNumber,
        customerId: order.customerId, customerName: order.customerName, siteId: order.siteId, siteName: order.siteName,
        shipmentNumber: shipmentNumbers[0] || null, quantity: order.quantity, unit: 'UNIT',
      });
      if (order.customerName && !customerSeen.has(order.customerId || order.customerName)) {
        customerSeen.add(order.customerId || order.customerName);
        items.push({ itemKind: 'CUSTOMER', customerId: order.customerId, customerName: order.customerName, quantity: order.quantity });
      }
      if (order.siteId && !siteSeen.has(order.siteId)) {
        siteSeen.add(order.siteId);
        items.push({ itemKind: 'SITE', siteId: order.siteId, siteName: order.siteName, quantity: order.quantity });
      }
      for (const shipmentNumber of shipmentNumbers) {
        items.push({ itemKind: 'SHIPMENT', shipmentNumber, quantity: order.quantity, orderId: order.orderId, orderNumber: order.orderNumber });
      }
      productSeen.add(order.productName);
    }
    return {
      sourceType: input.sourceType, sourceId: input.sourceId, sourceLabel,
      affectedOrders: orders.length, affectedProducts: productSeen.size,
      affectedCustomers: customerSeen.size, affectedSites: siteSeen.size,
      totalQuantity: Math.round(orders.reduce((s, o) => s + o.quantity, 0) * 100) / 100,
      shipments: [...shipments], items,
      orders: orders.map((o) => ({
        orderId: o.orderId, orderNumber: o.orderNumber, productName: o.productName,
        customerName: o.customerName ?? null, siteId: o.siteId ?? null, quantity: o.quantity,
      })),
    };
  }

  public createRecallRecord(input: CreateRecallDTO): RecallRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    const prior = this.ctx.idempotentPrior('RECALL_CREATE', input.idempotencyKey);
    if (prior) return this.getRecallRecord(prior)!;
    if (!input.reason?.trim()) throw new Error('سبب الاستدعاء مطلوب.');
    const severity = input.severity ?? 'MEDIUM';
    if (!['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(severity)) throw new Error('درجة خطورة الاستدعاء غير صالحة.');
    const simulation = this.simulateRecall(input);
    const year = new Date().getFullYear();
    const count = Number(this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM manufacturing_recalls WHERE recall_number LIKE ?`, [`RC-${year}-%`])[0]?.n) || 0;
    const recallNumber = `RC-${year}-${String(count + 1).padStart(4, '0')}`;
    const id = newId('rcl');
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `INSERT INTO manufacturing_recalls
          (id, recall_number, source_type, source_id, source_label, status, severity, reason,
           affected_orders, affected_products, affected_customers, affected_sites, total_quantity,
           summary_json, notes, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, recallNumber, input.sourceType, input.sourceId, simulation.sourceLabel, severity, input.reason.trim(),
         simulation.affectedOrders, simulation.affectedProducts, simulation.affectedCustomers,
         simulation.affectedSites, simulation.totalQuantity, JSON.stringify(simulation), input.notes?.trim() || null,
         actor.id, now, now]);
      for (const item of simulation.items) {
        this.ctx.db.run(
          `INSERT INTO manufacturing_recall_items
            (id, recall_id, item_kind, product_id, product_name, batch_id, batch_number, order_id, order_number,
             customer_id, customer_name, site_id, site_name, shipment_number, quantity, unit, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [newId('rcli'), id, item.itemKind, item.productId ?? null, item.productName ?? null,
           item.batchId ?? null, item.batchNumber ?? null, item.orderId ?? null, item.orderNumber ?? null,
           item.customerId ?? null, item.customerName ?? null, item.siteId ?? null, item.siteName ?? null,
           item.shipmentNumber ?? null, item.quantity, item.unit ?? null, item.notes ?? null]);
      }
      this.ctx.rememberIdempotent('RECALL_CREATE', input.idempotencyKey, id);
    });
    this.ctx.audit('إنشاء سجل استدعاء', id, {
      recallNumber, sourceType: input.sourceType, sourceId: input.sourceId,
      orders: simulation.affectedOrders, customers: simulation.affectedCustomers,
    });
    return this.getRecallRecord(id)!;
  }

  public getRecallRecords(filter?: { status?: RecallRecord['status']; sourceType?: RecallRecord['sourceType'] }): RecallRecord[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view']);
    const conditions: string[] = [];
    const params: string[] = [];
    if (filter?.status) { conditions.push('status = ?'); params.push(filter.status); }
    if (filter?.sourceType) { conditions.push('source_type = ?'); params.push(filter.sourceType); }
    return this.ctx.db.query<any>(
      `SELECT * FROM manufacturing_recalls ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
       ORDER BY created_at DESC`, params
    ).map((row) => this.mapRecall(row, []));
  }

  public getRecallRecord(id: string): RecallRecord | null {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view']);
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_recalls WHERE id = ?', [id])[0];
    if (!row) return null;
    const items = this.ctx.db.query<any>('SELECT * FROM manufacturing_recall_items WHERE recall_id = ? ORDER BY item_kind, product_name', [id])
      .map((r) => ({
        itemKind: r.item_kind, productId: r.product_id, productName: r.product_name,
        batchId: r.batch_id, batchNumber: r.batch_number, orderId: r.order_id, orderNumber: r.order_number,
        customerId: r.customer_id, customerName: r.customer_name, siteId: r.site_id, siteName: r.site_name,
        shipmentNumber: r.shipment_number, quantity: Number(r.quantity) || 0, unit: r.unit, notes: r.notes,
      } as RecallAffectedItem));
    return this.mapRecall(row, items);
  }

  private mapRecall(row: any, items: RecallAffectedItem[]): RecallRecord {
    return {
      id: row.id, recallNumber: row.recall_number, sourceType: row.source_type, sourceId: row.source_id,
      sourceLabel: row.source_label, status: row.status, severity: row.severity, reason: row.reason,
      affectedOrders: Number(row.affected_orders) || 0, affectedProducts: Number(row.affected_products) || 0,
      affectedCustomers: Number(row.affected_customers) || 0, affectedSites: Number(row.affected_sites) || 0,
      totalQuantity: Number(row.total_quantity) || 0, summaryJson: row.summary_json, notes: row.notes,
      createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at,
      confirmedBy: row.confirmed_by, confirmedAt: row.confirmed_at, closedBy: row.closed_by, closedAt: row.closed_at,
      items,
    };
  }

  public updateRecallStatus(id: string, status: RecallRecord['status'], notes?: string): RecallRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.maintenance.manage']);
    if (!['DRAFT', 'INVESTIGATING', 'CONFIRMED', 'CLOSED', 'CANCELLED'].includes(status)) throw new Error('حالة الاستدعاء غير صالحة.');
    const row = this.ctx.db.query<any>('SELECT * FROM manufacturing_recalls WHERE id = ?', [id])[0];
    if (!row) throw new Error('سجل الاستدعاء غير موجود.');
    if (row.status === 'CLOSED' && status !== 'CLOSED') throw new Error('الاستدعاء المغلق لا يعاد فتحه.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_recalls
       SET status = ?, notes = COALESCE(?, notes), updated_at = ?,
           confirmed_by = CASE WHEN ? = 'CONFIRMED' THEN ? ELSE confirmed_by END,
           confirmed_at = CASE WHEN ? = 'CONFIRMED' THEN ? ELSE confirmed_at END,
           closed_by = CASE WHEN ? IN ('CLOSED','CANCELLED') THEN ? ELSE closed_by END,
           closed_at = CASE WHEN ? IN ('CLOSED','CANCELLED') THEN ? ELSE closed_at END
       WHERE id = ?`,
      [status, notes?.trim() || null, now, status, actor.id, status, now, status, actor.id, status, now, id]
    );
    this.ctx.audit('تحديث حالة استدعاء', id, { status, notes: notes?.trim() || null });
    return this.getRecallRecord(id)!;
  }

  private resolveInvestigationSeed(input: GenealogyInvestigationInput): { orderId: string; seed: GenealogyInvestigation['seed'] } {
    if (input.orderId) return { orderId: input.orderId, seed: { kind: 'ORDER', id: input.orderId, label: input.orderId } };
    if (input.batchId) {
      const row = this.ctx.db.query<any>(
        'SELECT id, batch_number AS batchNumber, production_order_id AS orderId FROM manufacturing_batch_records WHERE id = ?',
        [input.batchId],
      )[0];
      if (!row) throw new Error('سجل التشغيلة غير موجود.');
      return { orderId: row.orderId, seed: { kind: 'BATCH', id: row.id, label: row.batchNumber } };
    }
    if (input.serialNumber) {
      const row = this.ctx.db.query<any>(
        'SELECT id, serial_number AS serialNumber, production_order_id AS orderId FROM manufacturing_serial_numbers WHERE id = ? OR serial_number = ?',
        [input.serialNumber, input.serialNumber],
      )[0];
      if (!row) throw new Error('الرقم التسلسلي غير موجود.');
      if (!row.orderId) throw new Error('الرقم التسلسلي غير مرتبط بأمر إنتاج.');
      return { orderId: row.orderId, seed: { kind: 'SERIAL', id: row.id, label: row.serialNumber } };
    }
    if (input.productBatchId) {
      const row = this.ctx.db.query<any>(
        'SELECT id, batch_number AS batchNumber, production_order_id AS orderId FROM product_batches WHERE id = ?',
        [input.productBatchId],
      )[0];
      if (!row) throw new Error('دفعة المنتج غير موجودة.');
      if (!row.orderId) throw new Error('دفعة المنتج غير مرتبطة بأمر إنتاج.');
      return { orderId: row.orderId, seed: { kind: 'PRODUCT_BATCH', id: row.id, label: row.batchNumber } };
    }
    throw new Error('حدد أمر إنتاج أو تشغيلة أو رقمًا تسلسليًا أو دفعة منتج لبدء التحقيق.');
  }
}
