import { assertRowVersion } from '../../../shared/optimisticLock';
import { v4 as uuidv4 } from 'uuid';
import { assertWorkCenterEligible } from './workCenters';
import type { ManufacturingContext } from './context';
import type {
  BillOfMaterials,
  BomCostEstimate,
  BomItem,
  BomLeafRequirement,
  BomLevelLine,
  BomOperation,
  BomStockAlert,
  CreateBomDTO,
  UpdateBomDTO,
  BomOperationInput,
  BomApproval,
  BomApproverRole,
  BomCostAnalysis,
  BomCycle,
  BomSimulation,
  BomSimulationItemChange,
  BomStockShortage,
  BomTreeNode,
  BomWhereUsedRow,
} from './types';

interface ProductUomRow {
  id: string;
  name?: string;
  baseUnit: string | null;
  costPrice: number;
}

/** Bill-of-materials queries. Extracted verbatim from ManufacturingService. */
export class BomsModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  /** Raw BOM + items loader without a permission check (callers authorize). */
  private loadBomWithItems(bomId: string): BillOfMaterials | null {
    const bom = this.ctx.db.query<BillOfMaterials>(
      `SELECT b.*, p.name AS product_name, a.route_id AS manufacturingRouteId
       FROM bills_of_materials b
       JOIN products p ON p.id = b.product_id
       LEFT JOIN manufacturing_bom_routes a ON a.bom_id = b.id
       WHERE b.id = ?`,
      [bomId]
    )[0];
    if (!bom) return null;
    bom.items = this.ctx.db.query<any>(
      `SELECT i.*, p.name AS component_name, sp.name AS substitute_name
       FROM bom_items i
       LEFT JOIN products p ON p.id = i.component_product_id
       LEFT JOIN products sp ON sp.id = i.substitute_product_id
       WHERE i.bom_id = ?
       ORDER BY COALESCE(i.sequence, 999999), i.created_at`,
      [bomId]
    ).map((row) => this.normalizeBomItem(row));
    return bom;
  }

  private normalizeBomItem(row: any): BomItem {
    return {
      ...row,
      quantity: Number(row.quantity) || 0,
      wastePercent: row.waste_percent == null ? 0 : Number(row.waste_percent),
      itemType: row.item_type ?? 'COMPONENT',
      isShared: Number(row.is_shared) === 1,
      sequence: row.sequence == null ? null : Number(row.sequence),
      conversionFactor: row.conversion_factor == null ? null : Number(row.conversion_factor),
      standardCost: row.standard_cost == null ? null : Number(row.standard_cost),
    } as BomItem;
  }

  /** Routing template lines of a BOM ordered by sequence. */
  public loadBomOperations(bomId: string): BomOperation[] {
    return this.ctx.db.query<BomOperation>(
      `SELECT o.*, w.name AS work_center_name, m.name AS machine_name
       FROM bom_operations o
       LEFT JOIN work_centers w ON w.id = o.work_center_id
       LEFT JOIN work_centers m ON m.id = o.machine_id
       WHERE o.bom_id = ?
       ORDER BY o.sequence, o.created_at`,
      [bomId]
    );
  }

  /** Insert one routing operation row; validates work center and times. */
  private insertBomOperation(
    db: { run: (sql: string, params: any[]) => void; query: <T = any>(sql: string, params?: any[]) => T[] },
    bomId: string,
    op: BomOperationInput,
    sequence: number,
    now: string
  ) {
    const wc = db.query<{ id: string }>(`SELECT id FROM work_centers WHERE id = ?`, [op.workCenterId])[0];
    if (!wc) throw new Error('مركز العمل المحدد في التوجيه غير موجود.');
    assertWorkCenterEligible(this.ctx, op.workCenterId, { skillRequired: op.skillRequired, operators: op.laborCount });
    const minutes = Number(op.minutesPerUnit);
    if (!Number.isFinite(minutes) || minutes < 0) throw new Error('دقائق العملية لكل وحدة يجب أن تكون رقماً غير سالب.');
    const setup = Math.max(0, Number(op.setupMinutes) || 0);
    const labor = Math.max(0, Math.floor(Number(op.laborCount) || 0));
    db.run(
      `INSERT INTO bom_operations (id, bom_id, work_center_id, sequence, minutes_per_unit, operation_name, setup_minutes, labor_count, skill_required, tools, safety_instructions, qc_points, instructions, machine_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `bopo_${uuidv4().replace(/-/g, '').slice(0, 12)}`, bomId, op.workCenterId, sequence, minutes,
        op.operationName?.trim() || null, setup, labor,
        op.skillRequired?.trim() || null, op.tools?.trim() || null,
        op.safetyInstructions?.trim() || null, op.qcPoints?.trim() || null,
        op.instructions?.trim() || null, op.machineId?.trim() || null, now,
      ]
    );
  }

  /**
   * Replace the routing template of a DRAFT BOM. Each entry is one operation:
   * work center + run minutes per finished unit (+ optional setup/crew/skill/
   * tools/safety/QC detail). Empty array clears the routing.
   */
  public async setBomOperations(bomId: string, operations: BomOperationInput[]): Promise<BomOperation[]> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const bom = this.getBom(bomId);
    if (bom.status !== 'DRAFT') throw new Error('لا يمكن تعديل التوجيه إلا على BOM مسودة.');
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(`DELETE FROM bom_operations WHERE bom_id = ?`, [bomId]);
      operations.forEach((op, index) => this.insertBomOperation(db, bomId, op, index, now));
    });
    this.ctx.audit('تحديث توجيه BOM', bomId, { operations: operations.length });
    return this.loadBomOperations(bomId);
  }

  /** Approve the routing template so planning/MES can rely on a frozen sequence. */
  public approveBomRouting(bomId: string): BomOperation[] {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const bom = this.getBom(bomId);
    if (bom.status !== 'DRAFT') throw new Error('لا يمكن اعتماد توجيه BOM معتمد مسبقاً.');
    const ops = this.loadBomOperations(bomId);
    if (!ops.length) throw new Error('لا توجد عمليات في المسار لاعتمادها.');
    this.ctx.db.run('UPDATE bom_operations SET routing_approved = 1 WHERE bom_id = ?', [bomId]);
    this.ctx.audit('اعتماد مسار التصنيع', bomId, { operations: ops.length });
    return this.loadBomOperations(bomId);
  }

  private loadProductUom(productId: string): ProductUomRow | null {
    return this.ctx.db.query<ProductUomRow>(
      `SELECT id, name, base_unit AS baseUnit, cost_price AS costPrice
       FROM products WHERE id = ?`,
      [productId]
    )[0] || null;
  }

  private findActiveBomForProduct(productId: string, siteId?: string | null): BillOfMaterials | null {
    const today = new Date().toISOString().slice(0, 10);
    const rows = this.ctx.db.query<{ id: string; validFrom: string | null; validTo: string | null }>(
      `SELECT id, valid_from AS validFrom, valid_to AS validTo
       FROM bills_of_materials WHERE product_id = ? AND status = 'ACTIVE'
       ORDER BY CASE WHEN ? IS NOT NULL AND site_id = ? THEN 0 WHEN site_id IS NULL THEN 1 ELSE 2 END,
                created_at DESC`,
      [productId, siteId ?? null, siteId ?? null]
    );
    const valid = rows.find((row) =>
      (!row.validFrom || row.validFrom <= today) && (!row.validTo || row.validTo >= today)
    );
    return valid ? this.loadBomWithItems(valid.id) : null;
  }

  /**
   * Rolled-up unit cost of a component: when the component has its own ACTIVE
   * BOM the cost is the exploded material cost of that BOM (recursive),
   * otherwise the product's recorded cost price. Cycle-safe via `visited`.
   */
  private rolledUnitCost(productId: string, visited = new Set<string>(), siteId?: string | null): number {
    const product = this.loadProductUom(productId);
    if (!product) return 0;
    if (visited.has(productId)) return Number(product.costPrice || 0) / 100;
    const subBom = this.findActiveBomForProduct(productId, siteId);
    if (!subBom || subBom.items.length === 0) return Number(product.costPrice || 0) / 100;
    visited.add(productId);
    try {
      const cost = subBom.items.reduce((sum, item) => {
        if (item.itemType === 'BYPRODUCT' || item.itemType === 'COPRODUCT') return sum;
        const qty = this.itemQtyRequired(item);
        return sum + qty * this.rolledUnitCost(item.componentProductId, visited, subBom.siteId);
      }, 0);
      return cost;
    } finally {
      visited.delete(productId);
    }
  }

  /**
   * BOM item quantity in the component's base stock unit. `bom_items.quantity`
   * is canonically stored in base units (the `unit` column is normalized to the
   * component's base unit at creation), so planning never re-interprets it.
   */
  private itemQtyInBase(item: BomItem): number {
    return Number(item.quantity) || 0;
  }

  /** Net quantity inflated by the item's preparation-loss percentage. */
  private itemQtyRequired(item: BomItem): number {
    return this.itemQtyInBase(item) * (1 + (Number(item.wastePercent) || 0) / 100);
  }

  public getBoms(productId?: string, siteId?: string): BillOfMaterials[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view']);
    const conditions: string[] = [];
    const params: Array<string> = [];
    if (productId) {
      conditions.push('b.product_id = ?');
      params.push(productId);
    }
    if (siteId) {
      // A site sees its own variant plus shared recipes (site_id NULL).
      conditions.push('(b.site_id = ? OR b.site_id IS NULL)');
      params.push(siteId);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const boms = this.ctx.db.query<BillOfMaterials>(
      `SELECT b.*, p.name AS product_name, a.route_id AS manufacturingRouteId
       FROM bills_of_materials b
       JOIN products p ON p.id = b.product_id
       LEFT JOIN manufacturing_bom_routes a ON a.bom_id = b.id
       ${where}
       ORDER BY b.created_at DESC`,
      params
    );
    const withItems = boms.map((bom) => ({
      ...bom,
      items: this.ctx.db.query<any>(
        `SELECT i.*, p.name AS component_name, sp.name AS substitute_name
         FROM bom_items i
         LEFT JOIN products p ON p.id = i.component_product_id
         LEFT JOIN products sp ON sp.id = i.substitute_product_id
         WHERE i.bom_id = ?
         ORDER BY COALESCE(i.sequence, 999999), i.created_at`,
        [bom.id]
      ).map((row) => this.normalizeBomItem(row)),
    }));
    return this.attachEstimatedCosts(withItems);
  }

  /** Estimated material cost per BOM unit using rolled-up component costs. */
  private attachEstimatedCosts(boms: BillOfMaterials[]): BillOfMaterials[] {
    return boms.map((bom) => ({
      ...bom,
      estimatedCost: Math.round(
        bom.items.reduce((sum, item) => {
          const sign = item.itemType === 'BYPRODUCT' || item.itemType === 'COPRODUCT' ? -1 : 1;
          return sum + sign * this.itemQtyRequired(item) * this.rolledUnitCost(item.componentProductId, new Set(), bom.siteId);
        }, 0) * 100
      ) / 100,
      standardMaterialCost: bom.standardMaterialCost ?? null,
    }));
  }

  /** Detailed cost breakdown for one BOM (base-unit quantities, rolled costs). */
  public getBomCostEstimate(bomId: string): BomCostEstimate {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.orders.view']);
    const bom = this.getBom(bomId);
    const items = bom.items.map((item) => {
      const qty = this.itemQtyRequired(item);
      const unitCost = this.rolledUnitCost(item.componentProductId, new Set(), bom.siteId);
      const sign = item.itemType === 'BYPRODUCT' || item.itemType === 'COPRODUCT' ? -1 : 1;
      return {
        componentProductId: item.componentProductId,
        componentName: item.componentName || item.componentProductId,
        quantity: qty,
        unitCost,
        lineCost: Math.round(sign * qty * unitCost * 100) / 100,
      };
    });
    return {
      bomId: bom.id,
      totalCost: Math.round(items.reduce((sum, item) => sum + item.lineCost, 0) * 100) / 100,
      items,
    };
  }

  /**
   * Explode a BOM into leaf-level material requirements for `quantity` units
   * of the finished product. Components that have their own ACTIVE BOM are
   * recursively exploded (sub-assemblies are treated as phantom until real
   * multi-level production orders exist). Quantities are returned in each
   * component's base stock unit and aggregated per product.
   */
  public getBomLeafRequirements(bomId: string, quantity = 1): BomLeafRequirement[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.orders.view', 'manufacturing.orders.create', 'manufacturing.orders.execute', 'manufacturing.quality.view', 'manufacturing.quality.manage']);
    const aggregated = new Map<string, number>();
    const visit = (currentBomId: string, parentQty: number, trail: Set<string>) => {
      if (trail.has(currentBomId)) {
        throw new Error('تعذر تفجير قائمة المواد: توجد دورة بين قوائم المواد (BOM).');
      }
      trail.add(currentBomId);
      const bom = this.loadBomWithItems(currentBomId);
      if (!bom) throw new Error('قائمة المواد غير موجودة.');
      for (const item of bom.items) {
        if (item.itemType === 'BYPRODUCT' || item.itemType === 'COPRODUCT') continue;
        const needed = this.itemQtyRequired(item) * parentQty;
        const subBom = this.findActiveBomForProduct(item.componentProductId, bom.siteId);
        if (subBom) {
          visit(subBom.id, needed, trail);
        } else {
          aggregated.set(item.componentProductId, (aggregated.get(item.componentProductId) || 0) + needed);
        }
      }
      trail.delete(currentBomId);
    };
    visit(bomId, quantity, new Set());

    const ids = [...aggregated.keys()];
    const names = new Map(
      ids.length === 0 ? [] : this.ctx.db.query<{ id: string; name: string; baseUnit: string }>(
        `SELECT id, name, base_unit AS baseUnit FROM products WHERE id IN (${ids.map(() => '?').join(',')})`,
        ids
      ).map((row) => [row.id, row])
    );
    return ids.map((id) => ({
      componentProductId: id,
      componentName: names.get(id)?.name,
      quantity: Math.round((aggregated.get(id) || 0) * 1e6) / 1e6,
      unit: names.get(id)?.baseUnit || 'PIECE',
    }));
  }

  /**
   * Critical-component alerts: components of ACTIVE BOMs whose total stock is
   * depleted or at/below the product reorder point.
   */
  public getBomStockAlerts(): BomStockAlert[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.orders.view']);
    const rows = this.ctx.db.query<{
      componentProductId: string; componentName: string; reorderPoint: number;
      bomId: string; bomName: string; productName: string;
    }>(
      `SELECT i.component_product_id AS componentProductId, p.name AS componentName,
              COALESCE(p.reorder_point, 0) AS reorderPoint,
              b.id AS bomId, b.name AS bomName, bp.name AS productName
       FROM bom_items i
       JOIN bills_of_materials b ON b.id = i.bom_id AND b.status = 'ACTIVE'
       JOIN products p ON p.id = i.component_product_id
       JOIN products bp ON bp.id = b.product_id
       ORDER BY b.name, i.created_at`
    );
    const stock = new Map<string, number>();
    for (const row of this.ctx.db.query<{ productId: string; qty: number }>(
      `SELECT product_id AS productId, COALESCE(SUM(quantity_m2), 0) AS qty
       FROM warehouse_stock GROUP BY product_id`
    )) {
      stock.set(row.productId, Number(row.qty || 0));
    }
    const groups = new Map<string, BomStockAlert>();
    for (const row of rows) {
      const availableQty = stock.get(row.componentProductId) ?? 0;
      const reorderPoint = Number(row.reorderPoint || 0);
      const severity = availableQty <= 0 ? 'OUT' : reorderPoint > 0 && availableQty <= reorderPoint ? 'LOW' : null;
      if (!severity) continue;
      const existing = groups.get(row.componentProductId);
      if (existing) {
        existing.usedBy.push({ bomId: row.bomId, bomName: row.bomName, productName: row.productName });
        continue;
      }
      groups.set(row.componentProductId, {
        componentProductId: row.componentProductId,
        componentName: row.componentName,
        reorderPoint,
        availableQty,
        severity,
        usedBy: [{ bomId: row.bomId, bomName: row.bomName, productName: row.productName }],
      });
    }
    return [...groups.values()].sort((a, b) =>
      (a.severity === b.severity ? a.availableQty - b.availableQty : a.severity === 'OUT' ? -1 : 1)
    );
  }

  public getBom(id: string): BillOfMaterials {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view']);
    const bom = this.loadBomWithItems(id);
    if (!bom) throw new Error('BOM غير موجود.');
    const withCost = this.attachEstimatedCosts([bom])[0];
    withCost.operations = this.loadBomOperations(id);
    return withCost;
  }

  public async createBom(input: CreateBomDTO): Promise<BillOfMaterials> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const prior = this.ctx.idempotentPrior('BOM_CREATE', input.idempotencyKey);
    if (prior) return this.getBom(prior);
    if (!input.productId) throw new Error('يجب اختيار المنتج المصنّع.');
    const product = this.ctx.db.query<{ id: string }>(`SELECT id FROM products WHERE id = ?`, [input.productId])[0];
    if (!product) throw new Error('المنتج المحدد غير موجود.');
    if (!input.name?.trim()) throw new Error('اسم BOM مطلوب.');
    if (input.siteId) {
      const site = this.ctx.db.query<{ id: string; branchId: string | null }>(
        'SELECT id, branch_id AS branchId FROM sites WHERE id = ?', [input.siteId])[0];
      if (!site) throw new Error('المصنع المحدد غير موجود.');
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new Error('يجب إضافة مكوّن واحد على الأقل إلى BOM.');
    }
    this.assertNoProductCycle(input.productId, input.items.map((item) => item.componentProductId));
    for (const item of input.items) {
      if (!(item.quantity > 0)) throw new Error('كمية المكوّن يجب أن تكون أكبر من صفر.');
      const component = this.loadProductUom(item.componentProductId);
      if (!component) throw new Error('أحد مكوّنات BOM غير موجود.');
      if (item.substituteProductId && !this.loadProductUom(item.substituteProductId)) {
        throw new Error('المادة البديلة المحددة غير موجودة.');
      }
      // Quantities are canonically stored in the component's base stock unit;
      // the unit label is normalized to it so planning never re-interprets.
      item.unit = component.baseUnit || item.unit?.trim() || 'PIECE';
    }

    const id = `bom_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO bills_of_materials (id, product_id, name, version, status, notes, valid_from, valid_to, requires_final_qc, site_id, bom_type, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.productId, input.name.trim(), input.version?.trim() || '1.0', input.notes?.trim() || null,
         input.validFrom || null, input.validTo || null, input.requiresFinalQc ? 1 : 0,
         input.siteId || null, input.bomType?.trim() || 'PRODUCTION', actor.id, now, now]
      );
      for (const item of input.items) {
        const bomItemId = `bomi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO bom_items
            (id, bom_id, component_product_id, quantity, unit, waste_percent, substitute_product_id, notes,
             item_type, is_shared, sequence, conversion_factor, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            bomItemId, id, item.componentProductId,
            item.quantity, item.unit || 'PIECE', Math.max(0, Number(item.wastePercent) || 0),
            item.substituteProductId || null, item.notes?.trim() || null,
            item.itemType || 'COMPONENT', item.isShared ? 1 : 0, item.sequence ?? null,
            item.conversionFactor ?? null, now,
          ]
        );
        if ((item as any).isPhantom === false) {
          this.ensureMrpSchema();
          db.run(`UPDATE bom_items SET is_phantom = 0 WHERE id = ?`, [bomItemId]);
        }
      }
      (input.operations || []).forEach((op, index) => {
        this.insertBomOperation(db, id, op, index, now);
      });
      this.ctx.audit('إنشاء BOM', id, { productId: input.productId, name: input.name.trim() }, {
        entityType: 'BOM',
        after: { productId: input.productId, name: input.name.trim(), status: 'DRAFT' },
      });
      this.ctx.rememberIdempotent('BOM_CREATE', input.idempotencyKey, id);
    });
    return this.getBom(id);
  }

  /**
   * Edit a DRAFT BOM header and/or replace its component list. ACTIVE/ARCHIVED
   * BOMs are immutable — create a new revision instead so historical orders
   * keep their material basis.
   */
  public async updateBom(id: string, input: UpdateBomDTO): Promise<BillOfMaterials> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const bom = this.getBom(id);
    assertRowVersion(this.ctx.db, 'bills_of_materials', id, input.expectedVersion);
    if (bom.status !== 'DRAFT') throw new Error('لا يمكن تعديل BOM إلا إذا كان مسودة — أنشئ نسخة جديدة.');
    if (bom.approvalStatus === 'PENDING') throw new Error('لا يمكن تعديل BOM أثناء انتظار الاعتماد — انتظر قرار المراجع.');
    const usedByOpenOrder = this.ctx.db.query<{ orderNumber: string }>(
      `SELECT order_number AS orderNumber FROM production_orders
       WHERE bom_id = ? AND status NOT IN ('COMPLETED','CANCELLED') LIMIT 1`, [id])[0];
    if (usedByOpenOrder) {
      throw new Error(`هذه النسخة مستخدمة في أمر إنتاج مفتوح (${usedByOpenOrder.orderNumber}) — أنشئ إصدارًا جديدًا بدل التعديل.`);
    }

    const updates: string[] = [];
    const headerParams: Array<any> = [];
    if (input.name !== undefined) {
      const name = input.name?.trim();
      if (!name) throw new Error('اسم BOM مطلوب.');
      updates.push('name = ?'); headerParams.push(name);
    }
    if (input.version !== undefined) {
      updates.push('version = ?'); headerParams.push(input.version?.trim() || '1.0');
    }
    if (input.notes !== undefined) {
      updates.push('notes = ?'); headerParams.push(input.notes?.trim() || null);
    }
    if (input.validFrom !== undefined) {
      updates.push('valid_from = ?'); headerParams.push(input.validFrom || null);
    }
    if (input.validTo !== undefined) {
      updates.push('valid_to = ?'); headerParams.push(input.validTo || null);
    }
    if (input.validFrom || input.validTo) {
      const from = input.validFrom || bom.validFrom;
      const to = input.validTo || bom.validTo;
      if (from && to && from > to) throw new Error('تاريخ بداية الصلاحية يجب أن يكون قبل تاريخ النهاية.');
    }
    if (input.requiresFinalQc !== undefined) {
      updates.push('requires_final_qc = ?'); headerParams.push(input.requiresFinalQc ? 1 : 0);
    }
    if (input.siteId !== undefined) {
      if (input.siteId) {
        const site = this.ctx.db.query<{ id: string }>('SELECT id FROM sites WHERE id = ?', [input.siteId])[0];
        if (!site) throw new Error('المصنع المحدد غير موجود.');
      }
      updates.push('site_id = ?'); headerParams.push(input.siteId || null);
    }
    if (input.bomType !== undefined) {
      updates.push('bom_type = ?'); headerParams.push(input.bomType?.trim() || 'PRODUCTION');
    }

    const items = input.items;
    if (items !== undefined) this.assertNoProductCycle(bom.productId, items.map((item) => item.componentProductId));
    if (items !== undefined) {
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error('يجب إضافة مكوّن واحد على الأقل إلى BOM.');
      }
      for (const item of items) {
        if (!(item.quantity > 0)) throw new Error('كمية المكوّن يجب أن تكون أكبر من صفر.');
        const component = this.loadProductUom(item.componentProductId);
        if (!component) throw new Error('أحد مكوّنات BOM غير موجود.');
        if (item.substituteProductId && !this.loadProductUom(item.substituteProductId)) {
          throw new Error('المادة البديلة المحددة غير موجودة.');
        }
        item.unit = component.baseUnit || item.unit?.trim() || 'PIECE';
      }
    }

    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      if (updates.length > 0) {
        updates.push('updated_at = ?'); headerParams.push(now);
        headerParams.push(id);
        db.run(`UPDATE bills_of_materials SET ${updates.join(', ')} WHERE id = ?`, headerParams);
      }
      if (items !== undefined) {
        db.run(`DELETE FROM bom_items WHERE bom_id = ?`, [id]);
        for (const item of items) {
          const bomItemId = `bomi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
          db.run(
            `INSERT INTO bom_items
              (id, bom_id, component_product_id, quantity, unit, waste_percent, substitute_product_id, notes,
               item_type, is_shared, sequence, conversion_factor, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              bomItemId, id, item.componentProductId,
              item.quantity, item.unit || 'PIECE', Math.max(0, Number(item.wastePercent) || 0),
              item.substituteProductId || null, item.notes?.trim() || null,
              item.itemType || 'COMPONENT', item.isShared ? 1 : 0, item.sequence ?? null,
              item.conversionFactor ?? null, now,
            ]
          );
          if ((item as any).isPhantom === false) {
            this.ensureMrpSchema();
            db.run(`UPDATE bom_items SET is_phantom = 0 WHERE id = ?`, [bomItemId]);
          }
        }
      }
    });
    this.ctx.audit('تعديل BOM', id, { fields: Object.keys(input) });
    return this.getBom(id);
  }

  public activateBom(id: string): BillOfMaterials {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const bom = this.getBom(id);
    if (bom.status !== 'DRAFT') throw new Error('لا يمكن تفعيل BOM إلا إذا كان مسودة.');
    if (bom.items.length === 0) throw new Error('لا يمكن تفعيل BOM بدون مكوّنات.');
    const otherActive = this.ctx.db.query<{ id: string }>(
      `SELECT id FROM bills_of_materials
       WHERE product_id = ? AND status = 'ACTIVE' AND id != ?
         AND COALESCE(branch_id, '') = COALESCE(?, '')
         AND COALESCE(site_id, '') = COALESCE(?, '')
       LIMIT 1`,
      [bom.productId, id, bom.branchId ?? null, bom.siteId ?? null]
    )[0];
    if (otherActive) {
      throw new Error('يوجد BOM نشط آخر لهذا المنتج — أرشفه أولاً لضمان مصدر واحد للحقيقة.');
    }

    const now = new Date().toISOString();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    this.ctx.db.run(
      `UPDATE bills_of_materials
       SET status = 'ACTIVE', approval_status = 'APPROVED', approved_by = ?, approved_at = ?, updated_at = ?
       WHERE id = ?`,
      [actor.id, now, now, id]
    );
    this.ctx.audit('تفعيل BOM', id, { productId: bom.productId });
    return this.getBom(id);
  }

  /**
   * Submit a DRAFT BOM for approval. The recipe becomes read-only (approval_status
   * = PENDING) until a reviewer approves or rejects it (segregation of duties).
   * The `status` column stays DRAFT to preserve the legacy CHECK constraint.
   */
  public submitBomForApproval(id: string): BillOfMaterials {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const bom = this.getBom(id);
    if (bom.status !== 'DRAFT') throw new Error('يمكن إرسال المسودات فقط للاعتماد.');
    if (bom.approvalStatus === 'PENDING') throw new Error('تم إرسال BOM للاعتماد بالفعل.');
    if (bom.items.length === 0) throw new Error('لا يمكن إرسال BOM بدون مكوّنات.');
    this.assertNoProductCycle(bom.productId, bom.items.map((item) => item.componentProductId));
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `UPDATE bills_of_materials
         SET approval_status = 'PENDING', submitted_by = ?, submitted_at = ?, updated_at = ?
         WHERE id = ?`,
        [actor.id, now, now, id]
      );
      this.ctx.db.run('DELETE FROM bom_approvals WHERE bom_id = ?', [id]);
      for (const role of ['ENGINEERING', 'QUALITY', 'PRODUCTION']) {
        this.ctx.db.run(
          `INSERT INTO bom_approvals (id, bom_id, approver_role, status, created_at)
           VALUES (?, ?, ?, 'PENDING', ?)`,
          [`bap_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, role, now]);
      }
    });
    this.ctx.audit('إرسال BOM للاعتماد', id, { productId: bom.productId });
    return this.getBom(id);
  }

  /** Approve a submitted BOM, making it the active recipe for the product. */
  public approveBom(id: string): BillOfMaterials {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const bom = this.getBom(id);
    if (bom.approvalStatus !== 'PENDING') throw new Error('يمكن اعتماد BOM في حالة انتظار الاعتماد فقط.');
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `UPDATE bom_approvals SET status = 'APPROVED', approver_id = ?, approver_name = ?, decided_at = ?
         WHERE bom_id = ? AND status = 'PENDING'`,
        [actor.id, actor.fullName || actor.username, now, id]);
      this.ctx.db.run(
        `UPDATE bills_of_materials SET approval_status = 'APPROVED', approved_by = ?, approved_at = ?,
           engineering_approved_by = ?, engineering_approved_at = ?, quality_approved_by = ?, quality_approved_at = ?,
           production_approved_by = ?, production_approved_at = ? WHERE id = ?`,
        [actor.id, now, actor.id, now, actor.id, now, actor.id, now, id]);
    });
    return this.activateBom(id);
  }

  /** Reject a submitted BOM, returning it to DRAFT for correction. */
  public rejectBom(id: string, reason?: string): BillOfMaterials {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const bom = this.getBom(id);
    if (bom.approvalStatus !== 'PENDING') throw new Error('يمكن رفض BOM في حالة انتظار الاعتماد فقط.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE bills_of_materials
       SET approval_status = 'REJECTED', notes = COALESCE(?, notes), updated_at = ?
       WHERE id = ?`,
      [reason?.trim() || null, now, id]
    );
    this.ctx.audit('رفض BOM', id, { productId: bom.productId, reason });
    return this.getBom(id);
  }

  public archiveBom(id: string): BillOfMaterials {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const bom = this.getBom(id);
    this.ctx.db.run(
      `UPDATE bills_of_materials SET status = 'ARCHIVED', updated_at = ? WHERE id = ?`,
      [new Date().toISOString(), id]
    );
    this.ctx.audit('أرشفة BOM', id, { productId: bom.productId });
    return this.getBom(id);
  }

  // ------------------------------------------------------------------
  // Multi-level MRP support (additive): explicit phantom flag per line.
  // ------------------------------------------------------------------

  /**
   * Confirm that the versioned migration has installed the multi-level MRP
   * schema. Services must not create or alter tables at runtime.
   */
  public ensureMrpSchema(): void {
    const tables = this.ctx.db.query<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('mrp_product_policies', 'mrp_runs')`
    );
    if (tables.length !== 2) throw new Error('مخطط MRP غير مهيأ. حدّث قاعدة البيانات ثم أعد المحاولة.');
  }

  /**
   * One-level view of a BOM for MRP: per-unit required quantity (incl. waste),
   * whether the line is a phantom, and the component's own ACTIVE BOM (if any).
   * A line without the explicit flag defaults to phantom (legacy behavior).
   */
  public getBomLevelLines(bomId: string): BomLevelLine[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.orders.view', 'manufacturing.orders.create']);
    this.ensureMrpSchema();
    const bom = this.loadBomWithItems(bomId);
    if (!bom) throw new Error('قائمة المواد غير موجودة.');
    return bom.items.map((item) => {
      const sub = this.findActiveBomForProduct(item.componentProductId);
      const flag = (item as any).isPhantom;
      return {
        bomItemId: item.id,
        componentProductId: item.componentProductId,
        componentName: item.componentName || item.componentProductId,
        unitQty: this.itemQtyRequired(item),
        wastePercent: Number((item as any).wastePercent) || 0,
        isPhantom: flag === undefined || flag === null ? true : Number(flag) !== 0,
        subBomId: sub ? sub.id : null,
        unit: item.unit,
      };
    });
  }

  /** Mark a BOM line as phantom (explode through) or make-to-stock/produced sub-assembly. */
  public setBomItemPhantom(bomItemId: string, isPhantom: boolean): void {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    this.ensureMrpSchema();
    const row = this.ctx.db.query<{ id: string; bomId: string }>(
      `SELECT id, bom_id AS bomId FROM bom_items WHERE id = ?`, [bomItemId]
    )[0];
    if (!row) throw new Error('بند BOM غير موجود.');
    this.ctx.db.run(`UPDATE bom_items SET is_phantom = ? WHERE id = ?`, [isPhantom ? 1 : 0, bomItemId]);
    this.ctx.audit('تعديل وضع Phantom لبند BOM', row.bomId, { bomItemId, isPhantom });
  }

  // ── Hierarchy / cycle protection ────────────────────────────────────────

  private findAnyBomForProduct(productId: string): BillOfMaterials | null {
    const row = this.ctx.db.query<{ id: string }>(
      `SELECT id FROM bills_of_materials
       WHERE product_id = ? AND status != 'ARCHIVED'
       ORDER BY CASE status WHEN 'ACTIVE' THEN 0 ELSE 1 END, created_at DESC LIMIT 1`, [productId])[0];
    return row ? this.loadBomWithItems(row.id) : null;
  }

  private productReaches(startProductId: string, targetProductId: string, visited = new Set<string>()): boolean {
    if (startProductId === targetProductId) return true;
    if (visited.has(startProductId)) return false;
    visited.add(startProductId);
    const bom = this.findAnyBomForProduct(startProductId);
    if (!bom) return false;
    for (const item of bom.items) {
      if (item.componentProductId === targetProductId) return true;
      if (this.productReaches(item.componentProductId, targetProductId, visited)) return true;
    }
    return false;
  }

  /** Refuses a component that is (transitively) the finished product itself. */
  private assertNoProductCycle(productId: string, componentIds: string[]): void {
    for (const componentId of componentIds) {
      if (!componentId) continue;
      if (componentId === productId || this.productReaches(componentId, productId)) {
        throw new Error('دورة غير صحيحة في شجرة BOM: المكوّن يعتمد في النهاية على المنتج النهائي نفسه.');
      }
    }
  }

  /** All invalid cycles across the BOM forest (archived BOMs are ignored). */
  public detectBomCycles(): BomCycle[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view']);
    const boms = this.ctx.db.query<any>(
      `SELECT b.id, b.product_id AS productId, b.name, p.name AS productName
       FROM bills_of_materials b JOIN products p ON p.id = b.product_id
       WHERE b.status != 'ARCHIVED'`);
    const items = this.ctx.db.query<any>(
      `SELECT i.bom_id AS bomId, i.component_product_id AS componentId, p.name AS componentName
       FROM bom_items i LEFT JOIN products p ON p.id = i.component_product_id`);
    const byProduct = new Map<string, any[]>();
    for (const bom of boms) byProduct.set(bom.productId, [...(byProduct.get(bom.productId) || []), bom]);
    const itemsByBom = new Map<string, any[]>();
    for (const item of items) itemsByBom.set(item.bomId, [...(itemsByBom.get(item.bomId) || []), item]);
    const cycles: BomCycle[] = [];
    const seen = new Set<string>();
    const dfs = (productId: string, productName: string, path: string[], bomPath: string[], stack: string[], depth: number) => {
      if (depth > 20) return;
      for (const bom of byProduct.get(productId) || []) {
        for (const item of itemsByBom.get(bom.id) || []) {
          const componentId = item.componentId;
          if (stack.includes(componentId)) {
            const cyclePath = [...path, componentId];
            const key = [...new Set(bomPath.concat(bom.id))].sort().join('|') + ':' + componentId;
            if (!seen.has(key)) {
              seen.add(key);
              cycles.push({ productId: componentId, productName: item.componentName || componentId, path: cyclePath, bomIds: [...new Set(bomPath.concat(bom.id))] });
            }
            continue;
          }
          dfs(componentId, item.componentName || componentId, [...path, componentId], [...bomPath, bom.id], [...stack, componentId], depth + 1);
        }
      }
    };
    for (const bom of boms) dfs(bom.productId, bom.productName, [bom.productId], [], [bom.productId], 0);
    return cycles;
  }

  /** Ordered multi-level tree of a BOM (site-aware sub-assemblies). */
  public getBomTree(bomId: string, quantity = 1): BomTreeNode {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view']);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر.');
    const bom = this.getBom(bomId);
    const build = (componentId: string, componentName: string, qty: number, unit: string, level: number, trail: Set<string>, itemType: string, isPhantom: boolean): BomTreeNode => {
      if (trail.has(componentId)) throw new Error('دورة في شجرة BOM — لا يمكن بناء التسلسل الهرمي.');
      const sub = this.findActiveBomForProduct(componentId, bom.siteId);
      const nextTrail = new Set(trail);
      nextTrail.add(componentId);
      return {
        productId: componentId, productName: componentName, bomId: sub?.id ?? null, quantity: qty,
        unit, level, isPhantom, itemType,
        children: sub ? sub.items.map((child) => build(
          child.componentProductId, child.componentName || child.componentProductId,
          this.itemQtyRequired(child) * qty, child.unit, level + 1, nextTrail,
          child.itemType || 'COMPONENT', child.isPhantom == null ? true : Number(child.isPhantom) !== 0,
        )) : [],
      };
    };
    return {
      productId: bom.productId, productName: bom.productName || bom.productId, bomId: bom.id,
      quantity, unit: 'UNIT', level: 0, isPhantom: false, itemType: 'FINISHED',
      children: bom.items.map((item) => build(
        item.componentProductId, item.componentName || item.componentProductId,
        this.itemQtyRequired(item) * quantity, item.unit, 1, new Set([bom.productId]),
        item.itemType || 'COMPONENT', item.isPhantom == null ? true : Number(item.isPhantom) !== 0,
      )),
    };
  }

  // ── Where-used / stock validation ────────────────────────────────────────

  public getWhereUsed(productId: string): BomWhereUsedRow[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view']);
    if (!productId) throw new Error('اختر المنتج/الخامة أولاً.');
    return this.ctx.db.query<any>(
      `SELECT i.id AS itemId, i.bom_id AS bomId, b.name AS bomName, b.version AS bomVersion,
              b.status AS bomStatus, b.site_id AS siteId, b.product_id AS productId,
              p.name AS productName, i.quantity, COALESCE(i.waste_percent, 0) AS wastePercent,
              COALESCE(i.item_type, 'COMPONENT') AS itemType, i.substitute_product_id AS substituteProductId
       FROM bom_items i
       JOIN bills_of_materials b ON b.id = i.bom_id
       JOIN products p ON p.id = b.product_id
       WHERE i.component_product_id = ? OR i.substitute_product_id = ?
       ORDER BY b.created_at DESC, i.created_at`,
      [productId, productId]
    );
  }

  public validateBomStock(bomId: string, quantity = 1): BomStockShortage[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.orders.view']);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر.');
    const needs = this.getBomLeafRequirements(bomId, quantity);
    if (needs.length === 0) return [];
    const ids = needs.map((n) => n.componentProductId);
    const ph = ids.map(() => '?').join(',');
    const stockRows = this.ctx.db.query<any>(
      `SELECT product_id AS productId, COALESCE(SUM(quantity_m2), 0) AS qty FROM warehouse_stock
       WHERE product_id IN (${ph}) GROUP BY product_id`, ids);
    const stock = new Map(stockRows.map((r) => [r.productId, Number(r.qty) || 0]));
    const productRows = this.ctx.db.query<any>(
      `SELECT id, base_unit AS baseUnit, COALESCE(reorder_point, 0) AS reorderPoint FROM products WHERE id IN (${ph})`, ids);
    const products = new Map(productRows.map((r) => [r.id, r]));
    return needs.map((need) => {
      const available = stock.get(need.componentProductId) ?? 0;
      return {
        componentProductId: need.componentProductId, componentName: need.componentName || need.componentProductId,
        required: need.quantity, available, shortage: Math.max(0, Math.round((need.quantity - available) * 1e6) / 1e6),
        unit: products.get(need.componentProductId)?.baseUnit || need.unit || 'PIECE',
        reorderPoint: Number(products.get(need.componentProductId)?.reorderPoint) || 0,
      };
    });
  }

  // ── Cost analysis / standard cost ───────────────────────────────────────

  public getBomCostAnalysis(bomId: string): BomCostAnalysis {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.orders.view']);
    const bom = this.getBom(bomId);
    const estimate = this.getBomCostEstimate(bomId);
    const operations = this.loadBomOperations(bomId);
    const wcIds = [...new Set(operations.map((op) => op.workCenterId))];
    const rates = new Map(
      wcIds.length === 0 ? [] : this.ctx.db.query<any>(
        `SELECT id, cost_per_hour AS costPerHour, COALESCE(overhead_per_hour, 0) AS overheadPerHour
         FROM work_centers WHERE id IN (${wcIds.map(() => '?').join(',')})`, wcIds
      ).map((r) => [r.id, { costPerHour: Number(r.costPerHour) / 100, overheadPerHour: Number(r.overheadPerHour) / 100 }])
    );
    let laborCost = 0;
    let overheadCost = 0;
    for (const op of operations) {
      const rate = rates.get(op.workCenterId);
      if (!rate) continue;
      const runHours = (Number(op.minutesPerUnit) || 0) / 60;
      const setupHours = (Number(op.setupMinutes) || 0) / 60;
      laborCost += runHours * rate.costPerHour;
      overheadCost += runHours * rate.overheadPerHour + setupHours * rate.costPerHour;
    }
    const materialCost = estimate.items.filter((i) => i.lineCost >= 0).reduce((s, i) => s + i.lineCost, 0);
    const byProductCredit = Math.abs(estimate.items.filter((i) => i.lineCost < 0).reduce((s, i) => s + i.lineCost, 0));
    return {
      bomId, productName: bom.productName || bom.productId,
      materialCost: Math.round(materialCost * 100) / 100,
      laborCost: Math.round(laborCost * 100) / 100,
      overheadCost: Math.round(overheadCost * 100) / 100,
      byProductCredit: Math.round(byProductCredit * 100) / 100,
      totalCost: Math.round((materialCost + laborCost + overheadCost - byProductCredit) * 100) / 100,
      items: estimate.items.map((i) => ({ ...i, itemType: bom.items.find((row) => row.componentProductId === i.componentProductId)?.itemType || 'COMPONENT' })),
    };
  }

  /** Recompute and cache the standard material cost on the BOM header. */
  public recalculateBomStandardCost(bomId: string): BillOfMaterials {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const bom = this.getBom(bomId);
    const cost = bom.estimatedCost ?? 0;
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE bills_of_materials SET standard_material_cost = ?, last_costed_at = ?, updated_at = ? WHERE id = ?`,
      [cost, now, now, bomId]);
    this.ctx.audit('إعادة حساب التكلفة القياسية لـBOM', bomId, { cost });
    return this.getBom(bomId);
  }

  // ── Simulation ──────────────────────────────────────────────────────────

  private explodeItems(items: BomItem[], quantity: number, siteId: string | null | undefined): Map<string, number> {
    const out = new Map<string, number>();
    const visit = (list: BomItem[], parentQty: number, trail: Set<string>) => {
      for (const item of list) {
        if (item.itemType === 'BYPRODUCT' || item.itemType === 'COPRODUCT') continue;
        const needed = this.itemQtyRequired(item) * parentQty;
        const sub = this.findActiveBomForProduct(item.componentProductId, siteId);
        if (sub) {
          if (trail.has(sub.id)) throw new Error('دورة في شجرة BOM أثناء المحاكاة.');
          visit(sub.items, needed, new Set([...trail, sub.id]));
        } else {
          out.set(item.componentProductId, (out.get(item.componentProductId) || 0) + needed);
        }
      }
    };
    visit(items, quantity, new Set());
    return out;
  }

  /**
   * What-if simulation: change quantities/material on a BOM and see the cost,
   * purchasing need and open production orders impact WITHOUT saving anything.
   */
  public simulateBomChange(bomId: string, changes: BomSimulationItemChange[], quantity = 1): BomSimulation {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.orders.view']);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر.');
    const bom = this.getBom(bomId);
    const baseItems = bom.items.map((i) => ({ ...i }));
    let simulated = baseItems.map((i) => ({ ...i }));
    for (const change of changes) {
      if (!change.componentProductId) continue;
      const index = simulated.findIndex((i) => i.componentProductId === change.componentProductId);
      if (change.remove) {
        simulated = simulated.filter((i) => i.componentProductId !== change.componentProductId);
        continue;
      }
      if (index >= 0) {
        const row = simulated[index];
        simulated[index] = {
          ...row,
          quantity: change.quantity ?? row.quantity,
          wastePercent: change.wastePercent ?? row.wastePercent,
          substituteProductId: change.substituteProductId !== undefined ? change.substituteProductId : row.substituteProductId,
        };
      } else if (change.quantity != null) {
        const product = this.loadProductUom(change.componentProductId);
        simulated.push({
          id: '', bomId, componentProductId: change.componentProductId,
          componentName: product?.name || change.componentProductId, quantity: change.quantity,
          unit: product?.baseUnit || 'PIECE', wastePercent: change.wastePercent ?? 0,
          substituteProductId: change.substituteProductId ?? null, notes: null, createdAt: '',
        } as BomItem);
      }
    }
    const cost = (list: BomItem[]) => list.reduce((sum, item) => {
      const sign = item.itemType === 'BYPRODUCT' || item.itemType === 'COPRODUCT' ? -1 : 1;
      return sum + sign * this.itemQtyRequired(item) * this.rolledUnitCost(item.componentProductId, new Set(), bom.siteId);
    }, 0);
    const baseCost = Math.round(cost(baseItems) * 100) / 100;
    const simulatedCost = Math.round(cost(simulated) * 100) / 100;

    const baseLeaves = this.explodeItems(baseItems, quantity, bom.siteId);
    const simLeaves = this.explodeItems(simulated, quantity, bom.siteId);
    const leafIds = [...new Set([...baseLeaves.keys(), ...simLeaves.keys()])];
    const stockRows = leafIds.length === 0 ? [] : this.ctx.db.query<any>(
      `SELECT product_id AS productId, COALESCE(SUM(quantity_m2), 0) AS qty FROM warehouse_stock
       WHERE product_id IN (${leafIds.map(() => '?').join(',')}) GROUP BY product_id`, leafIds);
    const stock = new Map(stockRows.map((r) => [r.productId, Number(r.qty) || 0]));
    const products = new Map(
      leafIds.length === 0 ? [] : this.ctx.db.query<any>(
        `SELECT id, name, base_unit AS baseUnit FROM products WHERE id IN (${leafIds.map(() => '?').join(',')})`, leafIds
      ).map((r) => [r.id, r])
    );

    const materialChanges = baseItems.map((item) => {
      const sim = simulated.find((s) => s.componentProductId === item.componentProductId);
      const baseQty = this.itemQtyRequired(item);
      const simQty = sim ? this.itemQtyRequired(sim) : 0;
      const unitCost = this.rolledUnitCost(item.componentProductId, new Set(), bom.siteId);
      const available = stock.get(item.componentProductId) ?? 0;
      return {
        componentProductId: item.componentProductId, componentName: item.componentName || item.componentProductId,
        baseQty, simulatedQty: simQty, deltaQty: Math.round((simQty - baseQty) * 1e6) / 1e6,
        unitCost, costDelta: Math.round((simQty - baseQty) * unitCost * 100) / 100,
        stockAvailable: available, suggestedPurchaseQty: Math.max(0, Math.round((simQty * quantity - available) * 1e6) / 1e6),
      };
    });
    for (const row of simulated) {
      if (baseItems.some((i) => i.componentProductId === row.componentProductId)) continue;
      const unitCost = this.rolledUnitCost(row.componentProductId, new Set(), bom.siteId);
      materialChanges.push({
        componentProductId: row.componentProductId, componentName: row.componentName || row.componentProductId,
        baseQty: 0, simulatedQty: this.itemQtyRequired(row), deltaQty: this.itemQtyRequired(row), unitCost,
        costDelta: Math.round(this.itemQtyRequired(row) * unitCost * 100) / 100,
        stockAvailable: stock.get(row.componentProductId) ?? 0,
        suggestedPurchaseQty: Math.max(0, Math.round((this.itemQtyRequired(row) * quantity - (stock.get(row.componentProductId) ?? 0)) * 1e6) / 1e6),
      });
    }
    const purchaseNeedsDelta = leafIds.map((id) => {
      const deltaQty = Math.round(((simLeaves.get(id) || 0) - (baseLeaves.get(id) || 0)) * 1e6) / 1e6;
      return {
        componentProductId: id, componentName: products.get(id)?.name || id, deltaQty,
        suggestedPurchaseQty: Math.max(0, Math.round(((simLeaves.get(id) || 0) - (stock.get(id) ?? 0)) * 1e6) / 1e6),
        unit: products.get(id)?.baseUnit || 'PIECE',
      };
    }).filter((r) => r.deltaQty !== 0 || r.suggestedPurchaseQty > 0);

    const openOrders = this.ctx.db.query<any>(
      `SELECT id, order_number AS orderNumber, quantity, COALESCE(produced_qty, 0) AS producedQty
       FROM production_orders WHERE bom_id = ? AND status NOT IN ('COMPLETED','CANCELLED')`, [bomId]);
    const openOrdersAffected = openOrders.map((o) => {
      const remainingQty = Math.max(0, Number(o.quantity) - Number(o.producedQty));
      return {
        orderId: o.id, orderNumber: o.orderNumber, remainingQty,
        costDelta: Math.round((simulatedCost - baseCost) * remainingQty * 100) / 100,
      };
    }).filter((o) => o.remainingQty > 0 && o.costDelta !== 0);
    return {
      bomId, quantity, baseCost, simulatedCost,
      costDelta: Math.round((simulatedCost - baseCost) * 100) / 100,
      materialChanges, purchaseNeedsDelta, openOrdersAffected,
      totalOpenOrdersCostDelta: Math.round(openOrdersAffected.reduce((s, o) => s + o.costDelta, 0) * 100) / 100,
    };
  }

  // ── Three-role approvals ────────────────────────────────────────────────

  public getBomApprovals(bomId: string): BomApproval[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view']);
    return this.ctx.db.query<any>(
      `SELECT id, bom_id AS bomId, approver_role AS approverRole, status, approver_id AS approverId,
              approver_name AS approverName, comment, decided_at AS decidedAt, created_at AS createdAt
       FROM bom_approvals WHERE bom_id = ? ORDER BY approver_role`, [bomId]);
  }

  public decideBomApproval(bomId: string, role: BomApproverRole, decision: 'APPROVED' | 'REJECTED', comment?: string): BillOfMaterials {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    if (!['ENGINEERING', 'QUALITY', 'PRODUCTION'].includes(role)) throw new Error('دور الاعتماد غير صالح.');
    if (!['APPROVED', 'REJECTED'].includes(decision)) throw new Error('قرار الاعتماد غير صالح.');
    if (decision === 'REJECTED' && !comment?.trim()) throw new Error('سبب الرفض مطلوب.');
    const bom = this.getBom(bomId);
    if (bom.status !== 'DRAFT' || bom.approvalStatus !== 'PENDING') throw new Error('BOM ليس بانتظار الاعتماد.');
    const row = this.ctx.db.query<any>(
      'SELECT * FROM bom_approvals WHERE bom_id = ? AND approver_role = ?', [bomId, role])[0];
    if (!row) throw new Error('طلب الاعتماد لهذا الدور غير موجود.');
    if (row.status !== 'PENDING') throw new Error('تم البت في هذا الاعتماد مسبقًا.');
    const other = this.ctx.db.query<any>(
      `SELECT approver_id AS approverId FROM bom_approvals WHERE bom_id = ? AND approver_role != ? AND status = 'APPROVED'`,
      [bomId, role])[0];
    if (other?.approverId && other.approverId === actor.id) throw new Error('لا يمكن اعتماد أكثر من دور واحد بنفس المستخدم.');
    const now = new Date().toISOString();
    const column = role === 'ENGINEERING' ? 'engineering' : role === 'QUALITY' ? 'quality' : 'production';
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `UPDATE bom_approvals SET status = ?, approver_id = ?, approver_name = ?, comment = ?, decided_at = ? WHERE id = ?`,
        [decision, actor.id, actor.fullName || actor.username, comment?.trim() || null, now, row.id]);
      if (decision === 'REJECTED') {
        this.ctx.db.run(
          `UPDATE bills_of_materials SET approval_status = 'REJECTED', notes = COALESCE(?, notes), updated_at = ? WHERE id = ?`,
          [comment?.trim() || null, now, bomId]);
      } else {
        this.ctx.db.run(
          `UPDATE bills_of_materials SET ${column}_approved_by = ?, ${column}_approved_at = ? WHERE id = ?`,
          [actor.id, now, bomId]);
        const remaining = Number(this.ctx.db.query<any>(
          `SELECT COUNT(*) AS n FROM bom_approvals WHERE bom_id = ? AND status != 'APPROVED'`, [bomId])[0]?.n) || 0;
        if (remaining === 0) {
          this.ctx.db.run(`UPDATE bills_of_materials SET approval_status = 'APPROVED', updated_at = ? WHERE id = ?`, [now, bomId]);
        }
      }
    });
    this.ctx.audit('قرار اعتماد BOM', bomId, { role, decision, comment: comment?.trim() || null });
    return this.getBom(bomId);
  }
}
