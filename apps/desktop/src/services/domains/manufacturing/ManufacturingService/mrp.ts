import { v4 as uuidv4 } from 'uuid';
import type { ManufacturingContext } from './context';
import type { BomsModule } from './boms';
import type { ProductionOrdersModule } from './productionOrders';
import type {
  CreateMpsEntryDTO, MpsEntry, PurchaseSuggestion,
  MrpLotRule, MrpNetMaterial, MrpPeg, MrpPlannedOrder, MrpProductPolicy,
  MrpRunParams, MrpRunRecord, MrpRunResult,
} from './types';
import { PurchaseRequestService, type RequestPriority } from '../../purchases/PurchaseRequestService';
import { PurchaseOrderService } from '../../purchases/PurchaseOrderService';
import { assertDate } from './shared';
import { localDateString } from '../../../../utils/shared/date';

const round3 = (value: number) => Math.round(value * 1000) / 1000;

/** Material need enriched with need dates and supplier lead time. */
export interface MrpMaterialNeed extends PurchaseSuggestion {
  /** Earliest sales-order need date pegged to this requirement. */
  neededBy: string | null;
  /** products.lead_time_days used for planning. */
  leadTimeDays: number;
  /** Date the purchase must be raised: neededBy − leadTimeDays. */
  orderByDate: string | null;
}

export interface MrpPlannedProduction {
  orderItemId: string;
  salesOrderId: string;
  salesOrderNumber: string;
  customerName: string | null;
  productId: string;
  productName: string;
  quantity: number;
  unit: string | null;
  neededBy: string | null;
  /** Latest date production must start to meet neededBy (critical path). */
  latestStartDate: string | null;
  bomId: string;
  bomName: string;
}

export interface MrpPlan {
  plannedProduction: MrpPlannedProduction[];
  materialNeeds: MrpMaterialNeed[];
}

/** Planned production driven by an MPS (independent) demand entry. */
export interface MrpMpsPlanned {
  entryId: string;
  productId: string;
  productName: string;
  quantity: number;
  needDate: string;
  latestStartDate: string | null;
  bomId: string | null;
  bomName: string | null;
  warehouseId: string | null;
}

/** One weekly bucket of the time-phased MRP. */
export interface MrpTimeBucket {
  /** Monday (YYYY-MM-DD) starting the bucket week. */
  weekStart: string;
  weekEnd: string;
  plannedProduction: MrpPlannedProduction[];
  mpsPlanned: MrpMpsPlanned[];
  materialNeeds: MrpMaterialNeed[];
}

export interface TimePhasedMrp {
  weeks: number;
  buckets: MrpTimeBucket[];
  mpsEntries: MpsEntry[];
}

/**
 * Lightweight MRP: uncovered sales-order demand (make-to-order candidates)
 * is exploded through active multi-level BOMs and netted against available-
 * to-promise stock (on-hand minus reserved). Output is a planned production
 * list plus aggregated material purchase needs with need dates.
 */
export class MrpModule {
  private readonly ctx: ManufacturingContext;
  private readonly boms: BomsModule;
  private readonly orders: ProductionOrdersModule;
  constructor(ctx: ManufacturingContext, boms: BomsModule, orders: ProductionOrdersModule) {
    this.ctx = ctx;
    this.boms = boms;
    this.orders = orders;
  }

  public getMrpPlan(siteId?: string): MrpPlan {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.bom.view']);
    const candidates = this.orders.getSalesOrderProductionCandidates(siteId);
    const scope = this.ctx.branchAccess.sqlScope('so.branch_id', undefined, actor);

    // Warehouse + need date per sales order.
    const orderMeta = new Map<string, { warehouseId: string | null; neededBy: string | null }>();
    const orderIds = [...new Set(candidates.map((c) => c.salesOrderId))];
    if (orderIds.length > 0) {
      const placeholders = orderIds.map(() => '?').join(',');
      const rows = this.ctx.db.query<any>(
        `SELECT so.id, so.warehouse_id AS warehouseId, so.date AS neededBy FROM orders so
         WHERE so.id IN (${placeholders}) AND ${scope.clause}`,
        [...orderIds, ...scope.params]
      );
      for (const row of rows) {
        orderMeta.set(row.id, { warehouseId: row.warehouseId || null, neededBy: row.neededBy || null });
      }
    }

    // Critical-path production days per BOM: each routing operation consumes
    // minutesPerUnit × qty minutes on its work center; the longest single
    // center's days bounds the schedule (sequential ops on the same center).
    const routingDaysCache = new Map<string, number>();
    const routingDays = (bomId: string, quantity: number): number => {
      const key = `${bomId}|${quantity}`;
      if (routingDaysCache.has(key)) return routingDaysCache.get(key)!;
      const ops = this.boms.loadBomOperations(bomId);
      const perCenter = new Map<string, number>();
      for (const op of ops) {
        const wc = this.ctx.db.query<{ capacityPerDay: number }>(
          `SELECT capacity_per_day AS capacityPerDay FROM work_centers WHERE id = ?`,
          [op.workCenterId]
        )[0];
        const dailyMinutes = Math.max(1, (Number(wc?.capacityPerDay) || 0) * 60) || 480;
        const minutes = (Number(op.minutesPerUnit) || 0) * quantity;
        perCenter.set(op.workCenterId, (perCenter.get(op.workCenterId) || 0) + minutes / dailyMinutes);
      }
      const days = Math.max(0, ...perCenter.values());
      routingDaysCache.set(key, days);
      return days;
    };
    const minusDays = (date: string | null, days: number): string | null => {
      if (!date || days <= 0) return date;
      // UTC arithmetic: mixing local-time Dates with toISOString shifts the
      // result a day in positive-offset timezones.
      const d = new Date(`${date}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - Math.ceil(days));
      return d.toISOString().slice(0, 10);
    };

    const plannedProduction: MrpPlannedProduction[] = candidates.map((candidate) => {
      const meta = orderMeta.get(candidate.salesOrderId);
      const neededBy = meta?.neededBy ?? null;
      const quantity = Number(candidate.quantity) || 0;
      return {
        orderItemId: candidate.orderItemId,
        salesOrderId: candidate.salesOrderId,
        salesOrderNumber: candidate.salesOrderNumber,
        customerName: candidate.customerName ?? null,
        productId: candidate.productId,
        productName: candidate.productName,
        quantity,
        unit: candidate.unit ?? null,
        neededBy,
        latestStartDate: minusDays(neededBy, routingDays(candidate.bomId, quantity)),
        bomId: candidate.bomId,
        bomName: candidate.bomName,
      };
    });

    // Explode each candidate's BOM and net leaf requirements against ATP.
    const needs = new Map<string, {
      componentProductId: string; componentName: string; warehouseId: string;
      requiredQty: number; salesOrders: Set<string>; neededBys: string[];
    }>();
    const atpCache = new Map<string, number>();
    const atp = (productId: string, warehouseId: string): number => {
      const key = `${productId}|${warehouseId}`;
      if (!atpCache.has(key)) {
        const row = this.ctx.db.query<{ atp: number }>(
          `SELECT COALESCE(quantity_m2, 0) - COALESCE(reserved_m2, 0) AS atp
           FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
          [warehouseId, productId]
        )[0];
        atpCache.set(key, Math.max(0, Number(row?.atp || 0)));
      }
      return atpCache.get(key)!;
    };

    for (const candidate of candidates) {
      const meta = orderMeta.get(candidate.salesOrderId);
      const warehouseId = meta?.warehouseId;
      if (!warehouseId) continue;
      const quantity = Number(candidate.quantity) || 0;
      if (quantity <= 0) continue;
      const requirements = this.boms.getBomLeafRequirements(candidate.bomId, quantity);
      for (const req of requirements) {
        const key = `${req.componentProductId}|${warehouseId}`;
        const group = needs.get(key) || {
          componentProductId: req.componentProductId,
          componentName: req.componentName || req.componentProductId,
          warehouseId,
          requiredQty: 0,
          salesOrders: new Set<string>(),
          neededBys: [],
        };
        group.requiredQty += Number(req.quantity) || 0;
        group.salesOrders.add(candidate.salesOrderNumber);
        const neededBy = orderMeta.get(candidate.salesOrderId)?.neededBy;
        if (neededBy) group.neededBys.push(neededBy);
        needs.set(key, group);
      }
    }

    // Net requirements against ATP once per product+warehouse.
    const atpUsed = new Map<string, number>();
    const materialNeeds: MrpMaterialNeed[] = [];
    const productIds = [...new Set([...needs.values()].map((n) => n.componentProductId))];
    const productMeta = new Map(
      productIds.length === 0 ? [] : this.ctx.db.query<{ id: string; costPrice: number; leadTimeDays: number | null }>(
        `SELECT id, cost_price AS costPrice, lead_time_days AS leadTimeDays FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`,
        productIds
      ).map((row) => [row.id, { cost: Number(row.costPrice || 0) / 100, leadTimeDays: Number(row.leadTimeDays ?? 7) }])
    );
    for (const group of needs.values()) {
      const key = `${group.componentProductId}|${group.warehouseId}`;
      const available = atp(group.componentProductId, group.warehouseId) - (atpUsed.get(key) || 0);
      const covered = Math.min(group.requiredQty, Math.max(0, available));
      atpUsed.set(key, (atpUsed.get(key) || 0) + covered);
      const suggestedQty = round3(Math.max(0, group.requiredQty - covered));
      if (suggestedQty <= 0) continue;
      const meta = productMeta.get(group.componentProductId);
      const unitCost = meta?.cost || 0;
      const neededBy = group.neededBys.length > 0 ? group.neededBys.sort()[0] : null;
      const leadTimeDays = meta?.leadTimeDays ?? 7;
      materialNeeds.push({
        componentProductId: group.componentProductId,
        componentName: group.componentName,
        warehouseId: group.warehouseId,
        totalRequiredQty: round3(group.requiredQty),
        availableQty: round3(Math.max(0, available)),
        suggestedQty,
        unitCost,
        estimatedValue: Math.round(suggestedQty * unitCost * 100) / 100,
        affectedOrders: group.salesOrders.size,
        orderNumbers: [...group.salesOrders],
        neededBy,
        leadTimeDays,
        orderByDate: neededBy ? minusDays(neededBy, leadTimeDays) : null,
      });
    }
    materialNeeds.sort((a, b) => (a.orderByDate || '9999').localeCompare(b.orderByDate || '9999') || b.estimatedValue - a.estimatedValue);

    return { plannedProduction, materialNeeds };
  }

  /**
   * Convert MRP material needs into purchase requests — one per warehouse —
   * with neededBy set to the lead-time-aware order-by date.
   */
  public async createPurchaseRequestsFromMrp(input?: {
    priority?: RequestPriority;
    warehouseId?: string;
  }): Promise<Array<{ warehouseId: string; requestId: string; requestNumber: string; itemsCount: number }>> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create']);
    const needs = this.getMrpPlan().materialNeeds
      .filter((row) => !input?.warehouseId || row.warehouseId === input.warehouseId);
    if (needs.length === 0) throw new Error('لا توجد احتياجات شراء في خطة MRP.');

    const byWarehouse = new Map<string, MrpMaterialNeed[]>();
    for (const need of needs) {
      const list = byWarehouse.get(need.warehouseId) || [];
      list.push(need);
      byWarehouse.set(need.warehouseId, list);
    }
    const purchaseRequests = new PurchaseRequestService();
    const created: Array<{ warehouseId: string; requestId: string; requestNumber: string; itemsCount: number }> = [];
    for (const [warehouseId, items] of byWarehouse) {
      const earliest = items.map((item) => item.orderByDate).filter((d): d is string => !!d).sort()[0];
      const request = await purchaseRequests.createRequest({
        warehouseId,
        neededBy: earliest,
        priority: input?.priority || 'HIGH',
        notes: `طلب شراء من خطة MRP: ${items.flatMap((item) => item.orderNumbers).slice(0, 10).join('، ')}`,
        items: items.map((item) => ({
          productId: item.componentProductId,
          quantityM2: item.suggestedQty,
          estimatedUnitCost: item.unitCost,
          notes: `عجز MRP: مطلوب ${item.totalRequiredQty} / متاح ${item.availableQty} — مهلة توريد ${item.leadTimeDays} يوم — أوامر: ${item.orderNumbers.join('، ')}`,
        })),
      });
      created.push({ warehouseId, requestId: request.id, requestNumber: request.requestNumber, itemsCount: items.length });
    }
    this.ctx.audit('إنشاء طلبات شراء من خطة MRP', 'purchase_requests', { count: created.length });
    return created;
  }

  /**
   * Convert MRP material needs directly into DRAFT purchase orders — one per
   * (supplier, warehouse) group. Supplier resolution order:
   *   1. supplier_items — cheapest active supply price for the product;
   *   2. products.approved_supplier_ids — first approved supplier;
   *   3. most recent product_batches.supplier_id (last purchased-from).
   * Needs with no resolvable supplier are skipped and returned so the caller
   * can fall back to purchase requests. PurchaseOrderService.createOrder
   * enforces `ui.purchases.orders.create` per call.
   */
  public async createPurchaseOrdersFromMrp(input?: { warehouseId?: string }): Promise<{
    orders: Array<{ supplierId: string; supplierName: string; orderId: string; orderNumber: string; itemsCount: number }>;
    skipped: MrpMaterialNeed[];
  }> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create']);
    const needs = this.getMrpPlan().materialNeeds
      .filter((row) => !input?.warehouseId || row.warehouseId === input.warehouseId);
    if (needs.length === 0) throw new Error('لا توجد احتياجات شراء في خطة MRP.');

    const productIds = [...new Set(needs.map((n) => n.componentProductId))];
    const placeholders = productIds.map(() => '?').join(',');

    // 1) supplier_items: cheapest active supply price per product.
    const supplyRows = productIds.length === 0 ? [] : await this.ctx.db.queryAsync<any>(
      `SELECT si.product_id AS productId, si.supplier_id AS supplierId, si.supply_price AS supplyPrice
       FROM supplier_items si
       JOIN suppliers s ON s.id = si.supplier_id AND s.is_active = 1
       WHERE si.is_active = 1 AND si.product_id IN (${placeholders})
       ORDER BY si.supply_price ASC`,
      productIds
    );
    const supplyByProduct = new Map<string, { supplierId: string; unitCost: number }>();
    for (const row of supplyRows) {
      if (supplyByProduct.has(row.productId)) continue; // cheapest first
      supplyByProduct.set(row.productId, {
        supplierId: row.supplierId,
        unitCost: Math.round((Number(row.supplyPrice) || 0) / 100 * 10000) / 10000,
      });
    }

    // 2)+3) fallbacks for products without a supplier_items row.
    const unresolved = productIds.filter((id) => !supplyByProduct.has(id));
    const fallback = new Map<string, { supplierId: string; unitCost: number | null }>();
    if (unresolved.length > 0) {
      const ph = unresolved.map(() => '?').join(',');
      const approvedRows = await this.ctx.db.queryAsync<any>(
        `SELECT id, approved_supplier_ids AS approvedSupplierIds FROM products WHERE id IN (${ph})`,
        unresolved
      );
      for (const row of approvedRows) {
        try {
          const ids = JSON.parse(row.approvedSupplierIds || '[]');
          const supplierId = Array.isArray(ids) ? ids.find((v) => typeof v === 'string' && v) : null;
          if (supplierId) fallback.set(row.id, { supplierId, unitCost: null });
        } catch { /* malformed JSON — try batch fallback */ }
      }
      const stillMissing = unresolved.filter((id) => !fallback.has(id));
      if (stillMissing.length > 0) {
        const ph2 = stillMissing.map(() => '?').join(',');
        const batchRows = await this.ctx.db.queryAsync<any>(
          `SELECT b.product_id AS productId, b.supplier_id AS supplierId
           FROM product_batches b
           JOIN (
             SELECT product_id, MAX(created_at) AS maxCreated
             FROM product_batches
             WHERE supplier_id IS NOT NULL AND product_id IN (${ph2})
             GROUP BY product_id
           ) latest ON latest.product_id = b.product_id AND latest.maxCreated = b.created_at
           WHERE b.supplier_id IS NOT NULL`,
          stillMissing
        );
        for (const row of batchRows) {
          if (!fallback.has(row.productId)) fallback.set(row.productId, { supplierId: row.supplierId, unitCost: null });
        }
      }
    }

    const resolved = new Map<string, { supplierId: string; unitCost: number | null }>();
    for (const [productId, hit] of supplyByProduct) resolved.set(productId, hit);
    for (const [productId, hit] of fallback) if (!resolved.has(productId)) resolved.set(productId, hit);

    const skipped = needs.filter((n) => !resolved.has(n.componentProductId));
    const usable = needs.filter((n) => resolved.has(n.componentProductId));

    const supplierNames = new Map<string, string>();
    const supplierIds = [...new Set([...resolved.values()].map((r) => r.supplierId))];
    if (supplierIds.length > 0) {
      const ph = supplierIds.map(() => '?').join(',');
      for (const row of this.ctx.db.query<{ id: string; name: string }>(
        `SELECT id, name FROM suppliers WHERE id IN (${ph})`, supplierIds)) {
        supplierNames.set(row.id, row.name);
      }
    }

    const byGroup = new Map<string, { supplierId: string; warehouseId: string; items: MrpMaterialNeed[] }>();
    for (const need of usable) {
      const supplierId = resolved.get(need.componentProductId)!.supplierId;
      const key = `${supplierId}|${need.warehouseId}`;
      const group = byGroup.get(key) || { supplierId, warehouseId: need.warehouseId, items: [] };
      group.items.push(need);
      byGroup.set(key, group);
    }

    const purchaseOrders = new PurchaseOrderService();
    const orders: Array<{ supplierId: string; supplierName: string; orderId: string; orderNumber: string; itemsCount: number }> = [];
    const errors: string[] = [];
    for (const group of byGroup.values()) {
      try {
        const earliest = group.items.map((i) => i.orderByDate).filter((d): d is string => !!d).sort()[0];
        const order = await purchaseOrders.createOrder({
          supplierId: group.supplierId,
          warehouseId: group.warehouseId,
          expectedDate: earliest || undefined,
          notes: `أمر شراء من خطة MRP: ${[...new Set(group.items.flatMap((i) => i.orderNumbers))].slice(0, 10).join('، ')}`,
          items: group.items.map((item) => {
            const supplierCost = resolved.get(item.componentProductId)!.unitCost;
            return {
              productId: item.componentProductId,
              quantityM2: item.suggestedQty,
              unitCost: supplierCost && supplierCost > 0 ? supplierCost : item.unitCost,
            };
          }),
        });
        orders.push({
          supplierId: group.supplierId,
          supplierName: supplierNames.get(group.supplierId) || group.supplierId,
          orderId: order.id,
          orderNumber: order.orderNumber,
          itemsCount: group.items.length,
        });
      } catch (error: any) {
        errors.push(`${supplierNames.get(group.supplierId) || group.supplierId}: ${error?.message || error}`);
      }
    }
    this.ctx.audit('إنشاء أوامر شراء من خطة MRP', 'purchase_orders', {
      orders: orders.length, skipped: skipped.length, errors: errors.length,
    });
    if (orders.length === 0 && errors.length > 0) {
      throw new Error(`تعذر إنشاء أوامر الشراء: ${errors.slice(0, 3).join(' | ')}`);
    }
    return { orders, skipped };
  }

  /**
   * Convert every uncovered sales-order candidate into a PLANNED production
   * order. Items that already got an order between plan and action are
   * skipped safely by the underlying duplicate check.
   */
  public async createProductionOrdersFromMrp(input?: {
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    notes?: string;
    /** المصنع المستهدف لكل الأوامر المنشأة (تخطيط مركزي عبر المواقع). */
    siteId?: string;
    /** تجاوز لكل عنصر بيع على حدة: orderItemId → siteId. */
    siteIdByOrderItem?: Record<string, string>;
  }): Promise<ProductionOrderLike[]> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create']);
    const candidates = this.orders.getSalesOrderProductionCandidates();
    const created: ProductionOrderLike[] = [];
    const skipped: string[] = [];
    for (const candidate of candidates) {
      try {
        const order = await this.orders.createProductionOrderFromSalesItem(candidate.orderItemId, {
          priority: input?.priority,
          notes: input?.notes,
          siteId: input?.siteIdByOrderItem?.[candidate.orderItemId] ?? input?.siteId,
        });
        created.push({
          id: order.id,
          orderNumber: order.orderNumber,
          productName: order.productName,
          quantity: order.quantity,
          status: order.status,
          salesOrderNumber: candidate.salesOrderNumber,
        });
      } catch {
        skipped.push(candidate.orderItemId);
      }
    }
    this.ctx.audit('تحويل خطة MRP إلى أوامر إنتاج', 'production_orders', {
      created: created.length,
      skipped: skipped.length,
    });
    return created;
  }

  // ------------------------------------------------------------------
  // Master Production Schedule (MPS): independent demand entries that feed
  // the time-phased MRP alongside uncovered sales-order demand.
  // ------------------------------------------------------------------

  public getMpsEntries(status?: 'OPEN' | 'CANCELLED', siteId?: string): MpsEntry[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.bom.view']);
    const scope = this.ctx.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: Array<string> = [...scope.params];
    if (status) { conditions.push('e.status = ?'); params.push(status); }
    const site = this.ctx.siteScope(siteId, 'e');
    if (site) { conditions.push(site.clause); params.push(...site.params); }
    return this.ctx.db.query<MpsEntry>(
      `SELECT e.*, p.name AS productName, b.name AS bomName, w.name AS warehouseName
       FROM manufacturing_mps_entries e
       JOIN products p ON p.id = e.product_id
       LEFT JOIN bills_of_materials b ON b.id = e.bom_id
       LEFT JOIN warehouses w ON w.id = e.warehouse_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.need_date, e.created_at`,
      params
    );
  }

  public async createMpsEntry(input: CreateMpsEntryDTO): Promise<MpsEntry> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create', 'manufacturing.bom.manage']);
    if (!input.productId) throw new Error('يجب اختيار المنتج.');
    if (!Number.isFinite(Number(input.quantity)) || Number(input.quantity) <= 0) {
      throw new Error('كمية الطلب الرئيسي يجب أن تكون أكبر من صفر.');
    }
    assertDate(input.needDate, 'تاريخ الاحتياج');

    const product = this.ctx.db.query<{ id: string }>(`SELECT id FROM products WHERE id = ?`, [input.productId])[0];
    if (!product) throw new Error('المنتج المحدد غير موجود.');

    const branchId = input.branchId || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);

    let warehouseId = input.warehouseId?.trim() || null;
    if (warehouseId) {
      const warehouseBranch = this.ctx.branchAccess.requireWarehouseAccess(warehouseId, actor);
      if (warehouseBranch !== branchId) throw new Error('المخزن لا يتبع الفرع المحدد.');
    } else {
      warehouseId = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM warehouses WHERE branch_id = ? ORDER BY is_default DESC, id ASC LIMIT 1`,
        [branchId]
      )[0]?.id || null;
    }

    // BOM: explicit choice must be ACTIVE and belong to the product; otherwise
    // fall back to the product's latest ACTIVE BOM (may be null → the entry
    // still appears as finished-goods demand but cannot explode materials).
    let bomId = input.bomId?.trim() || null;
    if (bomId) {
      const bom = this.ctx.db.query<{ id: string; productId: string; status: string }>(
        `SELECT id, product_id AS productId, status FROM bills_of_materials WHERE id = ?`, [bomId]
      )[0];
      if (!bom || bom.productId !== input.productId) throw new Error('قائمة المواد لا تتبع المنتج المحدد.');
      if (bom.status !== 'ACTIVE') throw new Error('يجب تفعيل قائمة المواد قبل استخدامها في التخطيط.');
    } else {
      bomId = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM bills_of_materials
         WHERE product_id = ? AND status = 'ACTIVE'
         ORDER BY updated_at DESC, created_at DESC LIMIT 1`,
        [input.productId]
      )[0]?.id || null;
    }

    const id = `mps_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    const siteId = input.siteId?.trim() || this.ctx.siteIdForBranch(branchId);
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_mps_entries
          (id, product_id, bom_id, quantity, warehouse_id, branch_id, site_id, need_date, source, status, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'MANUAL', 'OPEN', ?, ?, ?)`,
        [id, input.productId, bomId, Number(input.quantity), warehouseId, branchId, siteId, input.needDate,
         input.notes?.trim() || null, actor.id, now]
      );
      this.ctx.audit('إنشاء طلب إنتاج رئيسي (MPS)', id, { productId: input.productId, quantity: input.quantity, needDate: input.needDate });
    });
    return this.getMpsEntries().find((entry) => entry.id === id)!;
  }

  public async cancelMpsEntry(id: string): Promise<MpsEntry> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create']);
    const entry = this.getMpsEntries().find((row) => row.id === id);
    if (!entry) throw new Error('طلب الإنتاج الرئيسي غير موجود.');
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create', 'manufacturing.orders.view']);
    if (entry.branchId) this.ctx.branchAccess.requireBranchAccess(entry.branchId, actor);
    if (entry.status === 'CANCELLED') throw new Error('طلب الإنتاج الرئيسي ملغى بالفعل.');
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE manufacturing_mps_entries SET status = 'CANCELLED' WHERE id = ?`,
        [id]
      );
      this.ctx.audit('إلغاء طلب إنتاج رئيسي (MPS)', id, {});
    });
    return this.getMpsEntries().find((row) => row.id === id)!;
  }

  /**
   * Time-phased MRP over `weeks` weekly buckets (Monday-start). Combines
   * uncovered sales-order demand with OPEN MPS entries, explodes each through
   * its ACTIVE BOM, buckets planned production by need week, and nets leaf
   * material requirements bucket-by-bucket against ATP — stock covers the
   * earliest buckets first and shortages surface as per-week purchase needs
   * with lead-time-aware order-by dates.
   */
  public getTimePhasedMrp(weeks = 8, siteId?: string): TimePhasedMrp {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.bom.view']);
    const horizon = Math.min(52, Math.max(1, Math.floor(weeks)));

    const mondayOf = (dateStr: string): Date => {
      const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
      const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
      d.setUTCDate(d.getUTCDate() - dow);
      return d;
    };
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const addDays = (d: Date, days: number) => { const c = new Date(d); c.setUTCDate(c.getUTCDate() + days); return c; };
    const weekIndexOf = (dateStr: string | null): number => {
      const base = mondayOf(localDateString());
      if (!dateStr) return 0;
      const diffDays = Math.round((mondayOf(dateStr).getTime() - base.getTime()) / 86400000);
      return Math.min(horizon - 1, Math.max(0, Math.floor(diffDays / 7)));
    };

    const buckets: MrpTimeBucket[] = [];
    const baseMonday = mondayOf(localDateString());
    for (let i = 0; i < horizon; i += 1) {
      const start = addDays(baseMonday, i * 7);
      buckets.push({
        weekStart: iso(start),
        weekEnd: iso(addDays(start, 6)),
        plannedProduction: [],
        mpsPlanned: [],
        materialNeeds: [],
      });
    }

    // ---- Demand collection -------------------------------------------------
    interface Demand {
      kind: 'SALES' | 'MPS';
      productId: string; productName: string; bomId: string | null; bomName: string | null;
      quantity: number; warehouseId: string | null; neededBy: string | null;
      sales?: MrpPlannedProduction;
      mps?: MpsEntry;
    }
    const demands: Demand[] = [];

    const candidates = this.orders.getSalesOrderProductionCandidates(siteId);
    const orderIds = [...new Set(candidates.map((c) => c.salesOrderId))];
    const orderMeta = new Map<string, { warehouseId: string | null; neededBy: string | null }>();
    if (orderIds.length > 0) {
      const scope = this.ctx.branchAccess.sqlScope('so.branch_id', undefined, actor);
      const soSite = this.ctx.siteScope(siteId, 'so', false);
      const soSiteClause = soSite ? ` AND ${soSite.clause}` : '';
      const placeholders = orderIds.map(() => '?').join(',');
      for (const row of this.ctx.db.query<any>(
        `SELECT so.id, so.warehouse_id AS warehouseId, so.date AS neededBy FROM orders so
         WHERE so.id IN (${placeholders}) AND ${scope.clause}${soSiteClause}`,
        [...orderIds, ...scope.params, ...(soSite?.params ?? [])]
      )) orderMeta.set(row.id, { warehouseId: row.warehouseId || null, neededBy: row.neededBy || null });
    }

    const routingDaysCache = new Map<string, number>();
    const routingDays = (bomId: string, quantity: number): number => {
      const key = `${bomId}|${quantity}`;
      if (routingDaysCache.has(key)) return routingDaysCache.get(key)!;
      const ops = this.boms.loadBomOperations(bomId);
      const perCenter = new Map<string, number>();
      for (const op of ops) {
        const wc = this.ctx.db.query<{ capacityPerDay: number }>(
          `SELECT capacity_per_day AS capacityPerDay FROM work_centers WHERE id = ?`, [op.workCenterId]
        )[0];
        const dailyMinutes = Math.max(1, (Number(wc?.capacityPerDay) || 0) * 60) || 480;
        perCenter.set(op.workCenterId, (perCenter.get(op.workCenterId) || 0)
          + ((Number(op.minutesPerUnit) || 0) * quantity) / dailyMinutes);
      }
      const days = Math.max(0, ...perCenter.values());
      routingDaysCache.set(key, days);
      return days;
    };
    const minusDays = (date: string | null, days: number): string | null => {
      if (!date || days <= 0) return date;
      const d = new Date(`${date}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - Math.ceil(days));
      return d.toISOString().slice(0, 10);
    };

    for (const candidate of candidates) {
      const meta = orderMeta.get(candidate.salesOrderId);
      const neededBy = meta?.neededBy ?? null;
      const quantity = Number(candidate.quantity) || 0;
      const planned: MrpPlannedProduction = {
        orderItemId: candidate.orderItemId,
        salesOrderId: candidate.salesOrderId,
        salesOrderNumber: candidate.salesOrderNumber,
        customerName: candidate.customerName ?? null,
        productId: candidate.productId,
        productName: candidate.productName,
        quantity,
        unit: candidate.unit ?? null,
        neededBy,
        latestStartDate: minusDays(neededBy, routingDays(candidate.bomId, quantity)),
        bomId: candidate.bomId,
        bomName: candidate.bomName,
      };
      demands.push({
        kind: 'SALES', productId: candidate.productId, productName: candidate.productName,
        bomId: candidate.bomId, bomName: candidate.bomName, quantity,
        warehouseId: meta?.warehouseId ?? null, neededBy, sales: planned,
      });
      buckets[weekIndexOf(neededBy)].plannedProduction.push(planned);
    }

    const mpsEntries = this.getMpsEntries('OPEN', siteId);
    for (const entry of mpsEntries) {
      const quantity = Number(entry.quantity) || 0;
      const bomId = entry.bomId;
      const latestStart = bomId ? minusDays(entry.needDate, routingDays(bomId, quantity)) : null;
      const planned: MrpMpsPlanned = {
        entryId: entry.id, productId: entry.productId, productName: entry.productName || entry.productId,
        quantity, needDate: entry.needDate, latestStartDate: latestStart,
        bomId, bomName: entry.bomName ?? null, warehouseId: entry.warehouseId,
      };
      demands.push({
        kind: 'MPS', productId: entry.productId, productName: planned.productName,
        bomId, bomName: entry.bomName ?? null, quantity,
        warehouseId: entry.warehouseId, neededBy: entry.needDate, mps: entry,
      });
      buckets[weekIndexOf(entry.needDate)].mpsPlanned.push(planned);
    }

    // ---- Gross material requirements per (component, warehouse, week) ------
    interface GrossRow {
      componentProductId: string; componentName: string; warehouseId: string;
      week: number; qty: number; refs: Set<string>;
    }
    const gross = new Map<string, GrossRow>();
    for (const demand of demands) {
      if (!demand.bomId || !demand.warehouseId || demand.quantity <= 0) continue;
      const week = weekIndexOf(demand.neededBy);
      const requirements = this.boms.getBomLeafRequirements(demand.bomId, demand.quantity);
      for (const req of requirements) {
        const key = `${req.componentProductId}|${demand.warehouseId}|${week}`;
        const row = gross.get(key) || {
          componentProductId: req.componentProductId,
          componentName: req.componentName || req.componentProductId,
          warehouseId: demand.warehouseId!, week, qty: 0, refs: new Set<string>(),
        };
        row.qty += Number(req.quantity) || 0;
        row.refs.add(demand.kind === 'SALES' ? demand.sales!.salesOrderNumber : `MPS:${demand.productName}`);
        gross.set(key, row);
      }
    }

    // ---- Period-by-period netting against ATP ------------------------------
    const productIds = [...new Set([...gross.values()].map((g) => g.componentProductId))];
    const productMeta = new Map(
      productIds.length === 0 ? [] : this.ctx.db.query<{ id: string; costPrice: number; leadTimeDays: number | null }>(
        `SELECT id, cost_price AS costPrice, lead_time_days AS leadTimeDays FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`,
        productIds
      ).map((row) => [row.id, { cost: Number(row.costPrice || 0) / 100, leadTimeDays: Number(row.leadTimeDays ?? 7) }])
    );
    const atpCache = new Map<string, number>();
    const atp = (productId: string, warehouseId: string): number => {
      const key = `${productId}|${warehouseId}`;
      if (!atpCache.has(key)) {
        const row = this.ctx.db.query<{ atp: number }>(
          `SELECT COALESCE(quantity_m2, 0) - COALESCE(reserved_m2, 0) AS atp
           FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
          [warehouseId, productId]
        )[0];
        atpCache.set(key, Math.max(0, Number(row?.atp || 0)));
      }
      return atpCache.get(key)!;
    };

    // Group gross rows by component+warehouse, then walk weeks ascending.
    const byComponent = new Map<string, GrossRow[]>();
    for (const row of gross.values()) {
      const key = `${row.componentProductId}|${row.warehouseId}`;
      const list = byComponent.get(key) || [];
      list.push(row);
      byComponent.set(key, list);
    }
    const weekNeeds: Array<MrpMaterialNeed & { week: number }> = [];
    for (const rows of byComponent.values()) {
      rows.sort((a, b) => a.week - b.week);
      const { componentProductId, warehouseId } = rows[0];
      let available = atp(componentProductId, warehouseId);
      const meta = productMeta.get(componentProductId);
      const leadTimeDays = meta?.leadTimeDays ?? 7;
      const unitCost = meta?.cost || 0;
      for (const row of rows) {
        const covered = Math.min(row.qty, available);
        available = Math.max(0, available - row.qty);
        const suggestedQty = round3(Math.max(0, row.qty - covered));
        if (suggestedQty <= 0) continue;
        const neededBy = buckets[row.week].weekEnd;
        const orderByDate = minusDays(neededBy, leadTimeDays);
        weekNeeds.push({
          componentProductId, componentName: row.componentName, warehouseId,
          totalRequiredQty: round3(row.qty),
          availableQty: round3(covered),
          suggestedQty,
          unitCost,
          estimatedValue: Math.round(suggestedQty * unitCost * 100) / 100,
          affectedOrders: row.refs.size,
          orderNumbers: [...row.refs],
          neededBy,
          leadTimeDays,
          orderByDate,
          week: row.week,
        });
      }
    }
    for (const need of weekNeeds) {
      const { week, ...rest } = need;
      buckets[week].materialNeeds.push(rest);
      buckets[week].materialNeeds.sort((a, b) => (a.orderByDate || '9999').localeCompare(b.orderByDate || '9999') || b.estimatedValue - a.estimatedValue);
    }

    return { weeks: horizon, buckets, mpsEntries };
  }

  // ------------------------------------------------------------------
  // Multi-level MRP: make-vs-buy, lot sizing, safety stock, open supply,
  // pegging and persisted run records.
  // ------------------------------------------------------------------

  private readonly LOT_RULES: MrpLotRule[] = ['LOT_FOR_LOT', 'FIXED_QTY', 'MIN_MAX_MULTIPLE'];

  public getProductPolicies(): MrpProductPolicy[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.bom.view']);
    this.boms.ensureMrpSchema();
    return this.ctx.db.query<any>(
      `SELECT product_id AS productId, lot_rule AS lotRule, fixed_qty AS fixedQty, min_qty AS minQty,
              max_qty AS maxQty, multiple_qty AS multipleQty, COALESCE(safety_stock, 0) AS safetyStock
       FROM mrp_product_policies`
    ).map((r: any) => ({
      productId: r.productId,
      lotRule: (this.LOT_RULES.includes(r.lotRule) ? r.lotRule : 'LOT_FOR_LOT') as MrpLotRule,
      fixedQty: r.fixedQty ?? null, minQty: r.minQty ?? null, maxQty: r.maxQty ?? null,
      multipleQty: r.multipleQty ?? null, safetyStock: Number(r.safetyStock) || 0,
    }));
  }

  /** Upsert lot-sizing rule + safety stock for a product. */
  public setProductPolicy(input: Partial<MrpProductPolicy> & { productId: string }): MrpProductPolicy {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    this.boms.ensureMrpSchema();
    if (!input.productId) throw new Error('يجب اختيار المنتج.');
    const rule = input.lotRule || 'LOT_FOR_LOT';
    if (!this.LOT_RULES.includes(rule)) throw new Error('قاعدة تحديد حجم الدفعة غير صالحة.');
    const num = (v: unknown): number | null => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) throw new Error('قيم سياسة التخطيط يجب أن تكون أرقاماً غير سالبة.');
      return n;
    };
    const fixedQty = num(input.fixedQty), minQty = num(input.minQty), maxQty = num(input.maxQty), multipleQty = num(input.multipleQty);
    const safety = num(input.safetyStock) ?? 0;
    if (rule === 'FIXED_QTY' && !(fixedQty && fixedQty > 0)) throw new Error('الكمية الثابتة مطلوبة لهذه القاعدة.');
    if (minQty != null && maxQty != null && maxQty > 0 && minQty > maxQty) throw new Error('الحد الأدنى يجب ألا يتجاوز الحد الأقصى.');
    if (!this.ctx.db.query<{ id: string }>(`SELECT id FROM products WHERE id = ?`, [input.productId])[0]) {
      throw new Error('المنتج المحدد غير موجود.');
    }
    this.ctx.db.run(
      `INSERT INTO mrp_product_policies (product_id, lot_rule, fixed_qty, min_qty, max_qty, multiple_qty, safety_stock, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(product_id) DO UPDATE SET lot_rule = excluded.lot_rule, fixed_qty = excluded.fixed_qty,
         min_qty = excluded.min_qty, max_qty = excluded.max_qty, multiple_qty = excluded.multiple_qty,
         safety_stock = excluded.safety_stock, updated_at = excluded.updated_at`,
      [input.productId, rule, fixedQty, minQty, maxQty, multipleQty, safety, new Date().toISOString()]
    );
    this.ctx.audit('تحديث سياسة تخطيط MRP', input.productId, { rule, fixedQty, minQty, maxQty, multipleQty, safety });
    return { productId: input.productId, lotRule: rule, fixedQty, minQty, maxQty, multipleQty, safetyStock: safety };
  }

  /** Split a net requirement into lots according to the policy. */
  private lotSize(net: number, policy: MrpProductPolicy | undefined): number[] {
    if (net <= 0) return [];
    const rule = policy?.lotRule || 'LOT_FOR_LOT';
    if (rule === 'FIXED_QTY' && policy?.fixedQty && policy.fixedQty > 0) {
      const count = Math.ceil(net / policy.fixedQty - 1e-9);
      return Array.from({ length: count }, () => round3(policy.fixedQty!));
    }
    if (rule === 'MIN_MAX_MULTIPLE' && policy) {
      let q = net;
      if (policy.minQty && q < policy.minQty) q = policy.minQty;
      if (policy.multipleQty && policy.multipleQty > 0) q = Math.ceil(q / policy.multipleQty - 1e-9) * policy.multipleQty;
      if (policy.maxQty && policy.maxQty > 0 && q > policy.maxQty) {
        const lots: number[] = [];
        let rest = q;
        while (rest > 1e-9) { const l = Math.min(rest, policy.maxQty); lots.push(round3(l)); rest -= l; }
        return lots;
      }
      return [round3(q)];
    }
    return [round3(net)];
  }

  /**
   * Multi-level MRP run. Demand (uncovered sales items + OPEN MPS) is exploded
   * level by level: phantom lines are exploded through; non-phantom
   * manufactured sub-assemblies are netted against stock (minus safety stock)
   * and open production orders, lot-sized, and emitted as child planned
   * orders; purchased components are netted against stock, safety stock and
   * open purchase orders. Every row carries pegging back to its demand.
   * `persist` stores the run record (id, date, site, params, snapshot).
   */
  public async runMultiLevelMrp(params: MrpRunParams = {}, persist = true): Promise<MrpRunRecord> {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.bom.view']);
    if (persist) { this.ctx.guardWrites(); }
    this.boms.ensureMrpSchema();
    const includeMps = params.includeMps !== false;
    const useOpenPo = params.includeOpenPurchaseOrders !== false;
    const useOpenProd = params.includeOpenProductionOrders !== false;
    const siteId = params.siteId;

    const policies = new Map(this.getProductPolicies().map((p) => [p.productId, p]));
    const productNames = new Map<string, { name: string; leadTimeDays: number }>();
    const productInfo = (id: string) => {
      if (!productNames.has(id)) {
        const row = this.ctx.db.query<{ name: string; lead: number | null }>(
          `SELECT name, lead_time_days AS lead FROM products WHERE id = ?`, [id])[0];
        productNames.set(id, { name: row?.name || id, leadTimeDays: Number(row?.lead ?? 7) });
      }
      return productNames.get(id)!;
    };
    const minusDays = (date: string | null, days: number): string | null => {
      if (!date || days <= 0) return date;
      const d = new Date(`${date}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - Math.ceil(days));
      return d.toISOString().slice(0, 10);
    };
    const today = localDateString();
    const plannedExceptions = (neededBy: string | null, startBy: string | null): Array<{ code: string; severity: 'INFO' | 'WARNING' | 'CRITICAL'; message: string }> => {
      const rows: Array<{ code: string; severity: 'INFO' | 'WARNING' | 'CRITICAL'; message: string }> = [];
      if (!neededBy) rows.push({ code: 'NO_NEED_DATE', severity: 'WARNING', message: 'لا يوجد موعد احتياج معلوم لهذا المقترح.' });
      if (neededBy && neededBy < today) rows.push({ code: 'NEED_DATE_PAST', severity: 'CRITICAL', message: `موعد الاحتياج ${neededBy} مضى — أولوية قصوى.` });
      if (startBy && startBy < today && (!neededBy || neededBy >= today)) rows.push({ code: 'START_NOW', severity: 'CRITICAL', message: `يجب البدء فورًا (أحدث بدء ${startBy}).` });
      return rows;
    };
    const routingDays = (bomId: string, quantity: number): number => {
      const perCenter = new Map<string, number>();
      for (const op of this.boms.loadBomOperations(bomId)) {
        const wc = this.ctx.db.query<{ capacityPerDay: number }>(
          `SELECT capacity_per_day AS capacityPerDay FROM work_centers WHERE id = ?`, [op.workCenterId])[0];
        const dailyMinutes = Math.max(1, (Number(wc?.capacityPerDay) || 0) * 60) || 480;
        perCenter.set(op.workCenterId, (perCenter.get(op.workCenterId) || 0) + ((Number(op.minutesPerUnit) || 0) * quantity) / dailyMinutes);
      }
      return Math.max(0, ...perCenter.values());
    };

    // Supply pools consumed as the explosion proceeds (first-come demand order).
    const stockUsed = new Map<string, number>();
    const stockOf = (productId: string, warehouseId: string | null): number => {
      const row = warehouseId
        ? this.ctx.db.query<{ q: number }>(
            `SELECT COALESCE(quantity_m2,0) - COALESCE(reserved_m2,0) AS q FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
            [warehouseId, productId])[0]
        : undefined;
      return Math.max(0, Number(row?.q || 0));
    };
    const openProd = new Map<string, number>();
    if (useOpenProd) {
      for (const r of this.ctx.db.query<{ productId: string; qty: number }>(
        `SELECT product_id AS productId, COALESCE(SUM(quantity - COALESCE(produced_qty, 0)), 0) AS qty
         FROM production_orders WHERE status IN ('PLANNED','RELEASED','IN_PROGRESS') GROUP BY product_id`
      )) openProd.set(r.productId, Math.max(0, Number(r.qty) || 0));
    }
    const openProdTotal = new Map(openProd);
    const openPo = new Map<string, number>();
    if (useOpenPo) {
      try {
        for (const r of this.ctx.db.query<{ productId: string; warehouseId: string; qty: number }>(
          `SELECT i.product_id AS productId, po.warehouse_id AS warehouseId,
                  COALESCE(SUM(i.quantity_m2 - COALESCE(i.received_m2, 0)), 0) AS qty
           FROM purchase_order_items i JOIN purchase_orders po ON po.id = i.purchase_order_id
           WHERE po.status IN ('SENT','CONFIRMED','PARTIAL')
           GROUP BY i.product_id, po.warehouse_id`
        )) openPo.set(`${r.productId}|${r.warehouseId}`, Math.max(0, Number(r.qty) || 0));
      } catch { /* purchasing tables unavailable */ }
    }

    const plannedOrders: MrpPlannedOrder[] = [];
    const gross = new Map<string, {
      productId: string; warehouseId: string; qty: number; neededBys: string[]; pegs: Map<string, MrpPeg>;
      wastePercents: number[];
    }>();
    let seq = 0;

    const explode = (
      bomId: string, qty: number, warehouseId: string | null, neededBy: string | null,
      parentPlanId: string | null, level: number, pegs: MrpPeg[], trail: Set<string>
    ) => {
      if (trail.has(bomId)) throw new Error('تعذر تفجير قائمة المواد: توجد دورة بين قوائم المواد (BOM).');
      trail.add(bomId);
      for (const line of this.boms.getBomLevelLines(bomId)) {
        const need = line.unitQty * qty;
        if (need <= 0) continue;
        if (line.subBomId && line.isPhantom) {
          explode(line.subBomId, need, warehouseId, neededBy, parentPlanId, level, pegs, trail);
        } else if (line.subBomId) {
          // Make: net against stock above safety + open production orders.
          const pid = line.componentProductId;
          const policy = policies.get(pid);
          const skey = `${pid}|${warehouseId}`;
          const stockAvail = Math.max(0, stockOf(pid, warehouseId) - (policy?.safetyStock || 0) - (stockUsed.get(skey) || 0));
          const fromStock = Math.min(need, stockAvail);
          stockUsed.set(skey, (stockUsed.get(skey) || 0) + fromStock);
          const prodAvail = openProd.get(pid) || 0;
          const fromOpen = Math.min(need - fromStock, prodAvail);
          openProd.set(pid, prodAvail - fromOpen);
          // Safety stock replenishment is realised by netting stock above the floor only.
          const net = need - fromStock - fromOpen;
          for (const lot of this.lotSize(net, policy)) {
            const planId = `plan_${++seq}`;
            const startBy = minusDays(neededBy, routingDays(line.subBomId, lot));
            plannedOrders.push({
              planId, parentPlanId, level, productId: pid, productName: productInfo(pid).name,
              bomId: line.subBomId, quantity: lot, grossQty: round3(need),
              onHandCovered: round3(fromStock), openOrdersCovered: round3(fromOpen),
              warehouseId, neededBy, startBy,
              pegging: [...pegs, ...(parentPlanId ? [{ kind: 'PARENT' as const, ref: parentPlanId, label: `أمر أب ${parentPlanId}` }] : [])],
              exceptions: plannedExceptions(neededBy, startBy),
            });
            explode(line.subBomId, lot, warehouseId, startBy || neededBy, planId, level + 1, pegs, trail);
          }
        } else if (warehouseId) {
          const key = `${line.componentProductId}|${warehouseId}`;
          const g = gross.get(key) || { productId: line.componentProductId, warehouseId, qty: 0, neededBys: [] as string[], pegs: new Map<string, MrpPeg>(), wastePercents: [] as number[] };
          g.qty += need;
          if (line.wastePercent > 0) g.wastePercents.push(line.wastePercent);
          if (neededBy) g.neededBys.push(neededBy);
          for (const p of pegs) g.pegs.set(`${p.kind}:${p.ref}`, p);
          gross.set(key, g);
        }
      }
      trail.delete(bomId);
    };

    // Demand: uncovered sales items.
    const candidates = this.orders.getSalesOrderProductionCandidates(siteId);
    const orderIds = [...new Set(candidates.map((c) => c.salesOrderId))];
    const orderMeta = new Map<string, { warehouseId: string | null; neededBy: string | null }>();
    if (orderIds.length > 0) {
      const scope = this.ctx.branchAccess.sqlScope('so.branch_id', undefined, actor);
      for (const row of this.ctx.db.query<any>(
        `SELECT so.id, so.warehouse_id AS warehouseId, so.date AS neededBy FROM orders so
         WHERE so.id IN (${orderIds.map(() => '?').join(',')}) AND ${scope.clause}`,
        [...orderIds, ...scope.params]
      )) orderMeta.set(row.id, { warehouseId: row.warehouseId || null, neededBy: row.neededBy || null });
    }
    const topLevel = (productId: string, bomId: string, qty: number, wh: string | null, neededBy: string | null, peg: MrpPeg, orderItemId?: string) => {
      if (qty <= 0) return;
      const planId = `plan_${++seq}`;
      const startBy = minusDays(neededBy, routingDays(bomId, qty));
      plannedOrders.push({
        planId, parentPlanId: null, level: 0, productId, productName: productInfo(productId).name,
        bomId, quantity: round3(qty), grossQty: round3(qty), onHandCovered: 0, openOrdersCovered: 0,
        warehouseId: wh, neededBy, startBy, pegging: [peg], orderItemId: orderItemId ?? null,
        exceptions: plannedExceptions(neededBy, startBy),
      });
      explode(bomId, qty, wh, startBy || neededBy, planId, 1, [peg], new Set());
    };
    for (const c of candidates) {
      const meta = orderMeta.get(c.salesOrderId);
      topLevel(c.productId, c.bomId, Number(c.quantity) || 0, meta?.warehouseId ?? null, meta?.neededBy ?? null,
        { kind: 'SALES', ref: c.salesOrderNumber, label: `أمر بيع ${c.salesOrderNumber}${c.customerName ? ` — ${c.customerName}` : ''}` }, c.orderItemId);
    }
    if (includeMps) {
      for (const e of this.getMpsEntries('OPEN', siteId)) {
        if (!e.bomId) continue;
        topLevel(e.productId, e.bomId, Number(e.quantity) || 0, e.warehouseId, e.needDate,
          { kind: 'MPS', ref: e.id, label: `MPS ${e.productName || e.productId}` });
      }
    }

    // Net purchased components.
    const materials: MrpNetMaterial[] = [];
    for (const g of gross.values()) {
      const policy = policies.get(g.productId);
      const safety = policy?.safetyStock || 0;
      const skey = `${g.productId}|${g.warehouseId}`;
      const onHand = stockOf(g.productId, g.warehouseId);
      const usable = Math.max(0, onHand - safety - (stockUsed.get(skey) || 0));
      const fromStock = Math.min(g.qty, usable);
      stockUsed.set(skey, (stockUsed.get(skey) || 0) + fromStock);
      const poAvail = openPo.get(skey) || 0;
      const fromPo = Math.min(g.qty - fromStock, poAvail);
      openPo.set(skey, poAvail - fromPo);
      const prodAvail = openProd.get(g.productId) || 0;
      const fromProd = Math.min(g.qty - fromStock - fromPo, prodAvail);
      openProd.set(g.productId, prodAvail - fromProd);
      const net = g.qty - fromStock - fromPo - fromProd;
      if (net <= 1e-9) continue;
      const planned = this.lotSize(net, policy).reduce((a, b) => a + b, 0);
      const info = productInfo(g.productId);
      const neededBy = g.neededBys.length ? [...g.neededBys].sort()[0] : null;
      const orderByDate = minusDays(neededBy, info.leadTimeDays);
      const stockRow = g.warehouseId
        ? this.ctx.db.query<{ qty: number; reserved: number }>(
            `SELECT COALESCE(quantity_m2, 0) AS qty, COALESCE(reserved_m2, 0) AS reserved
             FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
            [g.warehouseId, g.productId])[0]
        : undefined;
      const stockOnHandQty = Number(stockRow?.qty) || 0;
      const reservedQty = Number(stockRow?.reserved) || 0;
      const exceptions: Array<{ code: string; severity: 'INFO' | 'WARNING' | 'CRITICAL'; message: string }> = [];
      if (!neededBy) exceptions.push({ code: 'NO_NEED_DATE', severity: 'WARNING', message: 'لا يوجد موعد احتياج معلوم لهذه الخامة.' });
      if (orderByDate && orderByDate < today) exceptions.push({ code: 'ORDER_LATE', severity: 'CRITICAL', message: `موعد طلب الشراء ${orderByDate} مضى — تأخر التوريد محتمل.` });
      if (neededBy && info.leadTimeDays > 0 && orderByDate && orderByDate < today) exceptions.push({ code: 'LEAD_TIME_SHORT', severity: 'CRITICAL', message: `مهلة التوريد ${info.leadTimeDays} يوم لا تكفي للوصول قبل ${neededBy}.` });
      if (safety > 0 && stockOnHandQty < safety) exceptions.push({ code: 'BELOW_SAFETY', severity: 'WARNING', message: `المخزون الفعلي ${stockOnHandQty} أقل من مخزون الأمان ${safety}.` });
      if (planned > net + 1e-6) exceptions.push({ code: 'LOT_ROUNDING', severity: 'INFO', message: `الكمية المخططة ${planned} أكبر من الصافي ${net} وفق قاعدة الدفعة.` });
      const wastePercent = g.wastePercents.length ? Math.max(...g.wastePercents) : 0;
      materials.push({
        componentProductId: g.productId, componentName: info.name, warehouseId: g.warehouseId,
        grossQty: round3(g.qty), onHandQty: round3(onHand), stockOnHandQty: round3(stockOnHandQty),
        reservedQty: round3(reservedQty), availableQty: round3(Math.max(0, stockOnHandQty - reservedQty)),
        safetyStock: safety,
        openPoQty: round3(fromPo), openProductionQty: round3(openProdTotal.get(g.productId) || 0),
        netQty: round3(net), plannedQty: round3(planned),
        lotRule: policy?.lotRule || 'LOT_FOR_LOT', neededBy, leadTimeDays: info.leadTimeDays,
        orderByDate, pegging: [...g.pegs.values()],
        minOrderQty: policy?.minQty ?? null, multipleQty: policy?.multipleQty ?? null, fixedOrderQty: policy?.fixedQty ?? null,
        wastePercent, yieldFactor: wastePercent > 0 && wastePercent < 100 ? round3(100 / (100 - wastePercent)) : 1,
        exceptions,
      });
    }
    materials.sort((a, b) => (a.orderByDate || '9999').localeCompare(b.orderByDate || '9999'));

    const result: MrpRunResult = { plannedOrders, materials, approval: { status: 'DRAFT' } };
    const now = new Date().toISOString();
    const record: MrpRunRecord = {
      id: `mrprun_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
      runDate: localDateString(), siteId: siteId?.trim() || null, params,
      plannedOrdersCount: plannedOrders.length, materialNeedsCount: materials.length,
      createdBy: actor.id, createdAt: now, result,
    };
    if (persist) {
      await this.ctx.db.executeDurableTransaction(async (db) => {
        db.run(
          `INSERT INTO mrp_runs (id, run_date, site_id, params, result, planned_orders_count, material_needs_count, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [record.id, record.runDate, record.siteId, JSON.stringify(params), JSON.stringify(result),
           record.plannedOrdersCount, record.materialNeedsCount, actor.id, now]
        );
        this.ctx.audit('تشغيل MRP متعدد المستويات', record.id, { planned: record.plannedOrdersCount, materials: record.materialNeedsCount });
      });
    }
    return record;
  }

  /** Saved MRP runs (newest first), without the heavy snapshot. */
  public listMrpRuns(limit = 30): MrpRunRecord[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.bom.view']);
    this.boms.ensureMrpSchema();
    return this.ctx.db.query<any>(
      `SELECT id, run_date AS runDate, site_id AS siteId, params, planned_orders_count AS plannedOrdersCount,
              material_needs_count AS materialNeedsCount, created_by AS createdBy, created_at AS createdAt
       FROM mrp_runs ORDER BY created_at DESC LIMIT ?`, [Math.min(200, Math.max(1, Math.floor(limit)))]
    ).map((r: any) => ({ ...r, params: this.safeJson(r.params, {}) }));
  }

  public getMrpRun(id: string): MrpRunRecord {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.bom.view']);
    this.boms.ensureMrpSchema();
    const r = this.ctx.db.query<any>(
      `SELECT id, run_date AS runDate, site_id AS siteId, params, result, planned_orders_count AS plannedOrdersCount,
              material_needs_count AS materialNeedsCount, created_by AS createdBy, created_at AS createdAt
       FROM mrp_runs WHERE id = ?`, [id])[0];
    if (!r) throw new Error('سجل تشغيل MRP غير موجود.');
    return { ...r, params: this.safeJson(r.params, {}), result: this.safeJson(r.result, undefined) };
  }

  private safeJson<T>(raw: unknown, fallback: T): T {
    try { return raw ? JSON.parse(String(raw)) : fallback; } catch { return fallback; }
  }

  /** Review decision: approve a saved MRP run before its proposals can be converted. */
  public approveMrpRun(runId: string, note?: string): MrpRunRecord {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create']);
    const run = this.getMrpRun(runId);
    const result: MrpRunResult = run.result ?? { plannedOrders: [], materials: [] };
    result.approval = {
      status: 'APPROVED',
      approvedBy: actor.id,
      approvedByName: actor.fullName || actor.username || null,
      approvedAt: new Date().toISOString(),
      note: note?.trim() || null,
    };
    this.ctx.db.run(`UPDATE mrp_runs SET result = ? WHERE id = ?`, [JSON.stringify(result), runId]);
    this.ctx.audit('اعتماد تشغيل MRP', runId, { note: note?.trim() || null });
    return this.getMrpRun(runId);
  }

  /**
   * Postpone / advance / cancel one proposal inside a saved run. Every decision
   * requires a reason and is audited; conversion uses the adjusted values.
   */
  public updateMrpProposal(runId: string, input: {
    planId?: string;
    componentProductId?: string;
    warehouseId?: string;
    neededBy?: string | null;
    startBy?: string | null;
    orderByDate?: string | null;
    plannedQty?: number | null;
    cancel?: boolean;
    reason: string;
  }): MrpRunRecord {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create']);
    const reason = input.reason?.trim();
    if (!reason) throw new Error('سبب القرار على المقترح مطلوب.');
    const validDate = (value: string | null | undefined) => value == null || value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value);
    if (!validDate(input.neededBy) || !validDate(input.startBy) || !validDate(input.orderByDate)) {
      throw new Error('التواريخ يجب أن تكون بصيغة YYYY-MM-DD.');
    }
    if (input.plannedQty != null && (!Number.isFinite(Number(input.plannedQty)) || Number(input.plannedQty) < 0)) {
      throw new Error('الكمية يجب أن تكون رقمًا غير سالب.');
    }
    const run = this.getMrpRun(runId);
    const result: MrpRunResult = run.result ?? { plannedOrders: [], materials: [] };
    if (input.planId) {
      const plan = result.plannedOrders.find((row) => row.planId === input.planId);
      if (!plan) throw new Error('مقترح أمر الإنتاج غير موجود في هذا التشغيل.');
      if (input.cancel) {
        plan.cancelled = true;
        plan.cancelReason = reason;
      } else {
        if (input.neededBy !== undefined) plan.neededBy = input.neededBy || null;
        if (input.startBy !== undefined) plan.startBy = input.startBy || null;
      }
      plan.decisionNote = reason;
    } else if (input.componentProductId) {
      const material = result.materials.find((row) =>
        row.componentProductId === input.componentProductId
        && (!input.warehouseId || row.warehouseId === input.warehouseId));
      if (!material) throw new Error('مقترح شراء الخامة غير موجود في هذا التشغيل.');
      if (input.cancel) {
        material.plannedQty = 0;
        material.exceptions = [...(material.exceptions || []), { code: 'CANCELLED', severity: 'INFO', message: `أُلغي بواسطة المشرف: ${reason}` }];
      } else {
        if (input.orderByDate !== undefined) material.orderByDate = input.orderByDate || null;
        if (input.plannedQty !== undefined && input.plannedQty !== null) material.plannedQty = Number(input.plannedQty);
      }
    } else {
      throw new Error('حدد مقترح إنتاج أو خامة.');
    }
    this.ctx.db.run(`UPDATE mrp_runs SET result = ? WHERE id = ?`, [JSON.stringify(result), runId]);
    this.ctx.audit('قرار على مقترح MRP', runId, {
      planId: input.planId || null, componentProductId: input.componentProductId || null,
      cancel: !!input.cancel, reason,
    });
    return this.getMrpRun(runId);
  }

  /**
   * Convert the planned orders of a saved run into real PLANNED production
   * orders, parents before children. Children carry parent_order_id and
   * peg_ref (demand label) so the order tree can be traced.
   */
  public async createProductionOrdersFromRun(runId: string, input?: { priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'; siteId?: string }): Promise<{
    created: Array<{ planId: string; orderId: string; orderNumber: string; parentOrderId: string | null }>;
    skipped: Array<{ planId: string; reason: string }>;
  }> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create']);
    this.boms.ensureMrpSchema();
    const run = this.getMrpRun(runId);
    if (run.result?.approval?.status !== 'APPROVED') {
      throw new Error('اعتمد تشغيل MRP قبل إنشاء أوامر الإنتاج.');
    }
    const plans = run.result?.plannedOrders || [];
    const created: Array<{ planId: string; orderId: string; orderNumber: string; parentOrderId: string | null }> = [];
    const skipped: Array<{ planId: string; reason: string }> = [];
    const orderByPlan = new Map<string, string>();
    for (const plan of [...plans].sort((a, b) => a.level - b.level)) {
      if (plan.productionOrderId || plan.cancelled) {
        skipped.push({ planId: plan.planId, reason: plan.productionOrderId ? 'محوَّل مسبقًا' : 'ملغى بقرار المشرف' });
        continue;
      }
      if (plan.parentPlanId && !orderByPlan.has(plan.parentPlanId)) {
        const parent = plans.find((row) => row.planId === plan.parentPlanId);
        if (parent?.productionOrderId) orderByPlan.set(parent.planId, parent.productionOrderId);
        else {
          skipped.push({ planId: plan.planId, reason: 'تعذر إنشاء الأمر الأب.' });
          continue;
        }
      }
      try {
        const peg = plan.pegging.filter((p) => p.kind !== 'PARENT').map((p) => p.label).join(' | ');
        const dueDate = plan.neededBy || undefined;
        const common = {
          priority: input?.priority || 'MEDIUM' as const, warehouseId: plan.warehouseId || undefined,
          siteId: input?.siteId || run.siteId || undefined,
          startDate: plan.startBy && (!dueDate || plan.startBy <= dueDate) ? plan.startBy : undefined,
          dueDate,
          notes: `MRP ${run.id}${peg ? ` — ${peg}` : ''}`,
        };
        const order = plan.orderItemId
          ? await this.orders.createProductionOrderFromSalesItem(plan.orderItemId, { ...common, bomId: plan.bomId, quantity: plan.quantity })
          : await this.orders.createProductionOrder({ productId: plan.productId, bomId: plan.bomId, quantity: plan.quantity, ...common });
        const parentOrderId = plan.parentPlanId ? orderByPlan.get(plan.parentPlanId)! : null;
        await this.ctx.db.runAsync(`UPDATE production_orders SET parent_order_id = ?, peg_ref = ? WHERE id = ?`,
          [parentOrderId, peg || null, order.id]);
        orderByPlan.set(plan.planId, order.id);
        created.push({ planId: plan.planId, orderId: order.id, orderNumber: order.orderNumber, parentOrderId });
      } catch (error: any) {
        skipped.push({ planId: plan.planId, reason: error?.message || String(error) });
      }
    }
    // Persist the created order ids so re-running the conversion can never duplicate them.
    if (created.length > 0 && run.result) {
      for (const row of created) {
        const plan = run.result.plannedOrders.find((candidate) => candidate.planId === row.planId);
        if (plan) plan.productionOrderId = row.orderId;
      }
      this.ctx.db.run(`UPDATE mrp_runs SET result = ? WHERE id = ?`, [JSON.stringify(run.result), runId]);
    }
    this.ctx.audit('تحويل تشغيل MRP إلى أوامر إنتاج متعددة المستويات', runId, { created: created.length, skipped: skipped.length });
    return { created, skipped };
  }
}

interface ProductionOrderLike {
  id: string;
  orderNumber: string;
  productName?: string;
  quantity: number;
  status: string;
  salesOrderNumber?: string;
}
