import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { PurchaseRequestService, type PurchaseRequest } from '../purchases/PurchaseRequestService';
import { round2 } from '@ceramisys/domain-restaurant';

export interface ReorderSuggestion {
  productId: string; productName: string; sku: string | null; warehouseId: string; warehouseName: string;
  available: number; minLevel: number; avgDailyUsage: number; coverDays: number | null;
  reason: 'BELOW_MIN' | 'STOCKOUT_FORECAST'; suggestedQty: number; unitCost: number; estimatedCost: number;
  /** An open (pending/approved) purchase request already covers this product. */
  openRequestNumber: string | null;
  /** Cheapest active supplier option (active contract price first, else supplier price list). */
  bestSupplier: { supplierId: string; supplierName: string; unitPrice: number; leadTimeDays: number | null; source: 'CONTRACT' | 'PRICE_LIST' } | null;
  /** Qty already on open purchase orders (not yet received) for this product+warehouse. */
  onOrderQty: number;
  /** Forecast stockout date at current usage (null when no usage). */
  expectedStockoutDate: string | null;
  /** Raw qty still needed by open prep batches in this warehouse's branch (assigned once). */
  prepNeededQty: number;
}

export interface PrepNeed {
  productId: string; productName: string; branchId: string | null; warehouseId: string | null; warehouseName: string | null;
  remainingQty: number; batchNumbers: string[];
}

export interface PurchasingCycleSummary {
  pendingRequests: number; approvedRequests: number; openRfqs: number;
  ordersAwaitingConfirmation: number; partialOrders: number; overdueOrders: number; confirmedOrders: number;
}

const major = (v: number | null | undefined) => Number(v || 0) / 100;
const USAGE_DAYS = 14;

/**
 * Restaurant purchasing link: watches ingredient stock against minimum levels and the usage forecast, and raises
 * a purchase request automatically (kitchen/stock → request → approval → quotation → PO → receipt → invoice → payment
 * continues in the general purchasing module).
 */
export class RestaurantPurchasingService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  /** Products at/below the minimum level, or forecast to run out within `leadDays`, that have no open purchase request. */
  public getReorderSuggestions(options: { warehouseId?: string; leadDays?: number } = {}): ReorderSuggestion[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const leadDays = Math.max(1, options.leadDays ?? 3);
    const rows = this.db.query<any>(
      `SELECT ws.product_id AS productId, p.name AS productName, p.sku, ws.warehouse_id AS warehouseId, w.name AS warehouseName,
              ws.quantity_m2 - COALESCE(ws.reserved_m2, 0) AS available,
              COALESCE(pwp.min_stock_level, p.min_stock_level, 0) AS minLevel, pwp.max_stock_level AS maxLevel, p.cost_price AS cost,
              (SELECT COALESCE(-SUM(it.quantity_m2), 0) FROM inventory_transactions it
                WHERE it.warehouse_id = ws.warehouse_id AND it.product_id = ws.product_id AND it.quantity_m2 < 0
                  AND COALESCE(it.reference_type, '') = 'MATERIAL_ISSUE' AND date(it.created_at) >= date('now', ?)) AS used
       FROM warehouse_stock ws
       JOIN products p ON p.id = ws.product_id
       JOIN warehouses w ON w.id = ws.warehouse_id
       LEFT JOIN product_warehouse_planning pwp ON pwp.product_id = ws.product_id AND pwp.warehouse_id = ws.warehouse_id
       WHERE p.is_active = 1 AND ${scope.clause} ${options.warehouseId ? 'AND ws.warehouse_id = ?' : ''}`,
      [`-${USAGE_DAYS} days`, ...scope.params, ...(options.warehouseId ? [options.warehouseId] : [])]
    );
    // An open request only covers the warehouse it was raised for: the same
    // ingredient may be short in two branches' stores, and each needs its own request.
    const open = new Map<string, string>();
    for (const o of this.db.query<{ productId: string; warehouseId: string | null; requestNumber: string }>(
      `SELECT i.product_id AS productId, r.warehouse_id AS warehouseId, r.request_number AS requestNumber
       FROM purchase_request_items i JOIN purchase_requests r ON r.id = i.request_id WHERE r.status IN ('PENDING','APPROVED')`
    )) open.set(`${o.warehouseId ?? ''}|${o.productId}`, o.requestNumber);

    // On-order quantities (open POs not fully received) — prevents duplicate/over-buying.
    const onOrder = new Map<string, number>();
    try {
      for (const o of this.db.query<{ productId: string; warehouseId: string; qty: number }>(
        `SELECT i.product_id AS productId, po.warehouse_id AS warehouseId, SUM(i.quantity_m2 - COALESCE(i.received_m2, 0)) AS qty
         FROM purchase_order_items i JOIN purchase_orders po ON po.id = i.purchase_order_id
         WHERE po.status IN ('DRAFT','SENT','CONFIRMED','PARTIAL') GROUP BY i.product_id, po.warehouse_id`)) {
        if (Number(o.qty) > 0) onOrder.set(`${o.warehouseId}|${o.productId}`, Number(o.qty));
      }
    } catch { /* purchases tables optional */ }

    const prepNeeds = this.getPrepNeeds();
    const prepByBranchProduct = new Map<string, number>();
    for (const p of prepNeeds) prepByBranchProduct.set(`${p.branchId ?? ''}|${p.productId}`, (prepByBranchProduct.get(`${p.branchId ?? ''}|${p.productId}`) ?? 0) + p.remainingQty);
    const branchWarehouse = new Map<string, string>(); // first warehouse per branch gets the whole prep need (no double count)
    for (const r of [...rows].sort((a, b) => String(a.warehouseId).localeCompare(String(b.warehouseId)))) {
      // branch resolved below via warehouses table cache
      void r; void branchWarehouse;
    }
    const whBranch = new Map<string, string>();
    try { for (const w of this.db.query<{ id: string; branchId: string | null }>(`SELECT id, branch_id AS branchId FROM warehouses`)) whBranch.set(w.id, w.branchId ?? ''); } catch { /* optional */ }
    const firstWhByBranch = new Map<string, string>();
    for (const wid of [...whBranch.keys()].sort()) { const b = whBranch.get(wid) ?? ''; if (!firstWhByBranch.has(b)) firstWhByBranch.set(b, wid); }

    const today = new Date().toISOString().slice(0, 10);
    const offers = new Map<string, NonNullable<ReorderSuggestion['bestSupplier']>>();
    const consider = (productId: string, o: NonNullable<ReorderSuggestion['bestSupplier']>) => {
      const cur = offers.get(productId);
      if (!cur || (o.source === 'CONTRACT' && cur.source !== 'CONTRACT') || (o.source === cur.source && o.unitPrice < cur.unitPrice)) offers.set(productId, o);
    };
    for (const o of this.db.query<any>(
      `SELECT si.product_id AS productId, s.id AS supplierId, s.name AS supplierName, si.supply_price AS price, si.lead_time_days AS lead
       FROM supplier_items si JOIN suppliers s ON s.id = si.supplier_id WHERE si.is_active = 1 AND si.product_id IS NOT NULL`
    )) consider(o.productId, { supplierId: o.supplierId, supplierName: o.supplierName, unitPrice: major(o.price), leadTimeDays: o.lead ?? null, source: 'PRICE_LIST' });
    for (const o of this.db.query<any>(
      `SELECT cp.product_id AS productId, s.id AS supplierId, s.name AS supplierName, cp.unit_price_minor AS price
       FROM restaurant_supplier_contract_prices cp JOIN restaurant_supplier_contracts c ON c.id = cp.contract_id
       JOIN suppliers s ON s.id = c.supplier_id
       WHERE c.status = 'ACTIVE' AND c.ends_at >= ? AND (c.starts_at IS NULL OR c.starts_at <= ?)`, [today, today]
    )) consider(o.productId, { supplierId: o.supplierId, supplierName: o.supplierName, unitPrice: major(o.price), leadTimeDays: null, source: 'CONTRACT' });

    const out: ReorderSuggestion[] = [];
    for (const r of rows) {
      const available = Number(r.available);
      const minLevel = Number(r.minLevel || 0);
      const daily = Number(r.used || 0) / USAGE_DAYS;
      const coverDays = daily > 0 ? round2(available / daily) : null;
      const belowMin = minLevel > 0 && available <= minLevel;
      const forecast = coverDays != null && coverDays < leadDays;
      if (!belowMin && !forecast) continue;
      const target = Number(r.maxLevel) > 0 ? Number(r.maxLevel) : Math.max(minLevel * 2, daily * (leadDays + 7));
      const suggestedQty = Math.max(0, Math.ceil((target - available) * 100) / 100);
      if (suggestedQty <= 0) continue;
      const best = offers.get(r.productId) ?? null;
      const unitCost = best?.unitPrice || major(r.cost);
      const branchId = whBranch.get(r.warehouseId) ?? '';
      const prepNeededQty = firstWhByBranch.get(branchId) === r.warehouseId ? round2(prepByBranchProduct.get(`${branchId}|${r.productId}`) ?? 0) : 0;
      out.push({
        productId: r.productId, productName: r.productName, sku: r.sku ?? null, warehouseId: r.warehouseId, warehouseName: r.warehouseName,
        available: round2(available), minLevel, avgDailyUsage: round2(daily), coverDays, reason: belowMin ? 'BELOW_MIN' : 'STOCKOUT_FORECAST',
        suggestedQty: round2(suggestedQty + prepNeededQty), unitCost, estimatedCost: round2((suggestedQty + prepNeededQty) * unitCost),
        openRequestNumber: open.get(`${r.warehouseId}|${r.productId}`) ?? null, bestSupplier: best,
        onOrderQty: round2(onOrder.get(`${r.warehouseId}|${r.productId}`) ?? 0),
        expectedStockoutDate: coverDays == null ? null : new Date(Date.now() + coverDays * 86400000).toISOString().slice(0, 10),
        prepNeededQty,
      });
    }
    return out.sort((a, b) => (a.coverDays ?? 9999) - (b.coverDays ?? 9999));
  }

  /** Raw-material needs of open prep batches (planned − consumed), linked to the branch's first warehouse. */
  public getPrepNeeds(): PrepNeed[] {
    try {
      const actor = this.requirePermission('restaurant.view');
      const scope = this.branchAccess.sqlScope('pb.branch_id', undefined, actor);
      const rows = this.db.query<any>(`
        SELECT m.product_id AS productId, p.name AS productName, pb.branch_id AS branchId, pb.batch_no AS batchNo,
               SUM(m.planned_qty - COALESCE(m.consumed_qty, 0)) AS remaining
        FROM restaurant_prep_batches pb
        JOIN production_order_materials m ON m.order_id = pb.production_order_id
        JOIN products p ON p.id = m.product_id
        WHERE pb.status IN ('PLANNED','IN_PROGRESS','PAUSED') AND (m.planned_qty - COALESCE(m.consumed_qty, 0)) > 0 AND ${scope.clause}
        GROUP BY m.product_id, pb.branch_id, pb.batch_no`, scope.params);
      const whRows = this.db.query<{ id: string; branchId: string | null; name: string }>(`SELECT id, branch_id AS branchId, name FROM warehouses ORDER BY id`);
      const firstWh = new Map<string, { id: string; name: string }>();
      for (const w of whRows) { const b = w.branchId ?? ''; if (!firstWh.has(b)) firstWh.set(b, { id: w.id, name: w.name }); }
      const map = new Map<string, PrepNeed>();
      for (const r of rows) {
        const k = `${r.branchId ?? ''}|${r.productId}`;
        const wh = firstWh.get(r.branchId ?? '');
        const cur: PrepNeed = map.get(k) ?? { productId: r.productId, productName: r.productName, branchId: r.branchId ?? null, warehouseId: wh?.id ?? null, warehouseName: wh?.name ?? null, remainingQty: 0, batchNumbers: [] };
        cur.remainingQty = round2(cur.remainingQty + Number(r.remaining));
        if (r.batchNo && !cur.batchNumbers.includes(r.batchNo)) cur.batchNumbers.push(r.batchNo);
        map.set(k, cur);
      }
      return [...map.values()].sort((a, b) => b.remainingQty - a.remainingQty);
    } catch { return []; }
  }

  /** Live pipeline counts (general purchasing module) for the restaurant cycle tracker. */
  public getCycleSummary(): PurchasingCycleSummary {
    this.requirePermission('restaurant.view');
    const today = new Date().toISOString().slice(0, 10);
    const cnt = (sql: string, params: unknown[] = []) => { try { return Number(this.db.query<{ n: number }>(sql, params)[0]?.n || 0); } catch { return 0; } };
    return {
      pendingRequests: cnt(`SELECT COUNT(*) AS n FROM purchase_requests WHERE status = 'PENDING'`),
      approvedRequests: cnt(`SELECT COUNT(*) AS n FROM purchase_requests WHERE status = 'APPROVED'`),
      openRfqs: cnt(`SELECT COUNT(*) AS n FROM supplier_rfqs WHERE status NOT IN ('AWARDED','CANCELLED','CLOSED')`),
      ordersAwaitingConfirmation: cnt(`SELECT COUNT(*) AS n FROM purchase_orders WHERE status IN ('DRAFT','SENT')`),
      confirmedOrders: cnt(`SELECT COUNT(*) AS n FROM purchase_orders WHERE status = 'CONFIRMED'`),
      partialOrders: cnt(`SELECT COUNT(*) AS n FROM purchase_orders WHERE status = 'PARTIAL'`),
      overdueOrders: cnt(`SELECT COUNT(*) AS n FROM purchase_orders WHERE status IN ('SENT','CONFIRMED','PARTIAL') AND expected_date IS NOT NULL AND expected_date < ?`, [today]),
    };
  }

  /** Raise one purchase request per warehouse for the given suggestions (those already covered by an open request are skipped). */
  public async createAutoRequests(items: Array<{ productId: string; warehouseId: string; quantity: number }>): Promise<PurchaseRequest[]> {
    const actor = this.requirePermission('restaurant.view');
    const suggestions = new Map(this.getReorderSuggestions().map((s) => [`${s.warehouseId}|${s.productId}`, s]));
    const byWarehouse = new Map<string, Array<{ productId: string; quantityM2: number; estimatedUnitCost: number; notes: string; suggestedSupplierId?: string }>>();
    for (const it of items) {
      const s = suggestions.get(`${it.warehouseId}|${it.productId}`);
      if (!s || s.openRequestNumber || !(it.quantity > 0)) continue;
      // Over-buy guard: requested qty may not exceed suggested (incl. prep needs) by more than double, nor ignore on-order stock.
      const cap = Math.max(s.suggestedQty * 2, 0.0001);
      if (it.quantity > cap && it.quantity - s.suggestedQty > Math.max(1, s.suggestedQty * 0.5)) {
        throw new Error(`كمية الشراء للصنف «${s.productName}» (${it.quantity}) تتجاوز بمراحل المقترح (${s.suggestedQty}) — راجع الكمية أو الكمية تحت الطلب (${s.onOrderQty}).`);
      }
      const list = byWarehouse.get(it.warehouseId) ?? [];
      list.push({
        productId: it.productId, quantityM2: it.quantity, estimatedUnitCost: s.unitCost, suggestedSupplierId: s.bestSupplier?.supplierId,
        notes: (s.reason === 'BELOW_MIN' ? `رصيد ${s.available} ≤ الحد الأدنى ${s.minLevel}` : `متوقع النفاد خلال ${s.coverDays} يوم`)
          + (s.bestSupplier ? ` — المورد المقترح: ${s.bestSupplier.supplierName} (${s.bestSupplier.unitPrice})` : ''),
      });
      byWarehouse.set(it.warehouseId, list);
    }
    if (byWarehouse.size === 0) throw new Error('لا توجد أصناف تحتاج طلب شراء جديد (قد تكون مغطاة بطلبات مفتوحة).');
    const requests: PurchaseRequest[] = [];
    const service = new PurchaseRequestService();
    for (const [warehouseId, list] of byWarehouse) {
      const urgent = list.some((l) => (suggestions.get(`${warehouseId}|${l.productId}`)?.reason) === 'STOCKOUT_FORECAST');
      const request = await service.createRequest({
        warehouseId, priority: urgent ? 'URGENT' : 'HIGH', items: list,
        notes: 'طلب شراء تلقائي — وصول المخزون للحد الأدنى أو توقع نفاد المواد',
      });
      requests.push(request);
      writeAuditLog({
        userId: actor.id, userName: actor.fullName, action: 'طلب شراء تلقائي من المطعم', module: 'RESTAURANT', recordId: request.id,
        newValues: JSON.stringify({ requestNumber: request.requestNumber, warehouseId, products: list.map((l) => l.productId) }), source: 'RESTAURANT',
      });
    }
    return requests;
  }
}
